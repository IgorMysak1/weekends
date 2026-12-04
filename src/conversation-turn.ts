import type {
  AiContent,
  AiMessage,
  AiProvider,
  AiRequest,
  AiUsage,
  OnText,
} from "./ai-provider.js";
import { type CurrentMenu, type HeldLocation, isRecent, stateBlock } from "./conversation-state.js";
import { conversationForAi, currentPlace, lastPlaceList } from "./conversation.js";
import type { Database } from "./database/client.js";
import type { ShownPlace, User } from "./database/schema.js";
import { type FoodProfile, nextQuestions } from "./food-profile.js";
import {
  findFoodProfile,
  isClarificationPending,
  isOnboardingFinished,
  setClarificationPending,
  updateFoodProfile,
} from "./food-profile-store.js";
import { foodProfileSummary, questionsText } from "./food-profile-text.js";
import {
  FIND_PLACE_TOOL,
  foundPlacesResult,
  inOrder,
  ORDER_PLACE_LIST_TOOL,
  parsePickedPlace,
  parsePlaceQuery,
  PICK_PLACE_TOOL,
  type PlaceQuery,
} from "./find-place-tool.js";
import {
  MENU_RECEIVED_TOOL,
  OPEN_EARLIER_MENU_TOOL,
  parseEarlierMenuPlace,
  parseMenuUrl,
  parseMenuWish,
  RECOMMEND_FROM_MENU_TOOL,
} from "./menu-received-tool.js";
import { messagesFor } from "./messages.js";
import {
  currentMenuText,
  nextStepInstruction,
  onboardingSystemPrompt,
  profileChatSystemPrompt,
} from "./onboarding-prompt.js";
import { parseSaveProfileInput, SAVE_PROFILE_TOOL } from "./save-profile-tool.js";

const MAX_AI_CALLS_PER_TURN = 5;
const PARAGRAPH_BREAK = "\n\n";

const ONBOARDING_TOOLS = [
  SAVE_PROFILE_TOOL,
  MENU_RECEIVED_TOOL,
  FIND_PLACE_TOOL,
  ORDER_PLACE_LIST_TOOL,
  PICK_PLACE_TOOL,
];
const CONVERSATION_TOOLS = [...ONBOARDING_TOOLS, RECOMMEND_FROM_MENU_TOOL, OPEN_EARLIER_MENU_TOOL];

export type PlaceSearch = { found: ShownPlace[] } | { problem: string; fallback: string };
export type EarlierMenu = CurrentMenu | { problem: string };

export type TurnHelpers = {
  findPlaces(query: PlaceQuery): Promise<PlaceSearch>;
  openEarlierMenu(place: string): Promise<EarlierMenu>;
};

export type ConversationTurn = {
  database: Database;
  ai: AiProvider;
  user: User;
  onText?: OnText;
  currentMenu?: CurrentMenu;
  location?: HeldLocation;
  helpers: TurnHelpers;
};

export type TurnOutcome = {
  text: string;
  profileSummary?: string;
  menuUrl?: string;
  menuWish?: string;
  placeList?: ShownPlace[];
  pickedPlaceId?: string;
  placeProblem?: string;
  request: Omit<AiRequest, "messages">;
  usage?: AiUsage;
};

type Mode = {
  system: string;
  tools: typeof CONVERSATION_TOOLS;
  progressNote: (profile: FoodProfile, clarificationPending: boolean) => string;
};

export async function takeConversationTurn(turn: ConversationTurn): Promise<TurnOutcome> {
  const { database, user } = turn;
  const finished = await isOnboardingFinished(database, user.id);
  const pendingAtStart = finished ? false : await isClarificationPending(database, user.id);
  const mode: Mode = finished
    ? {
        system: profileChatSystemPrompt(user.languageCode),
        tools: CONVERSATION_TOOLS,
        progressNote: () => "Saved. Now confirm briefly what changed.",
      }
    : {
        system: onboardingSystemPrompt(user.languageCode),
        tools: ONBOARDING_TOOLS,
        progressNote: (profile, pending) => `Saved.\n${nextStepInstruction(profile, pending)}`,
      };
  const result = await runTurn(turn, mode, pendingAtStart, finished);
  if (result.placeProblem && !result.placeList) {
    return { ...result, text: result.text || result.placeProblem };
  }
  if (finished || result.menuUrl || result.placeList || result.pickedPlaceId) {
    return {
      ...result,
      text:
        result.text ||
        (result.placeList || result.pickedPlaceId
          ? ""
          : messagesFor(user.languageCode).onboarding.askForMenu),
    };
  }
  const next = nextQuestions(result.profile);
  const waitingForFollowUp = result.clarificationPending && Boolean(result.text);
  if (waitingForFollowUp !== pendingAtStart) {
    await setClarificationPending(database, user.id, waitingForFollowUp);
  }
  if (!next && !waitingForFollowUp) {
    return { ...result, profileSummary: foodProfileSummary(result.profile, user.languageCode) };
  }
  return {
    ...result,
    text: result.text || (next ? questionsText(next, user.languageCode) : ""),
  };
}

async function runTurn(
  { database, ai, user, onText, currentMenu, location, helpers }: ConversationTurn,
  mode: Mode,
  pendingAtStart: boolean,
  finished: boolean,
) {
  let profile = await findFoodProfile(database, user.id);
  let clarificationPending = pendingAtStart;
  let menu = currentMenu;
  const recentLocation = isRecent(location) ? location : undefined;
  const request: Omit<AiRequest, "messages"> = {
    system: mode.system,
    ...(menu ? { context: currentMenuText(menu) } : {}),
    tools: mode.tools,
    cached: true,
  };
  const state = stateBlock({
    profile,
    currentMenu: menu,
    currentPlace: await currentPlace(database, user.id),
    placeList: await lastPlaceList(database, user.id),
    location: recentLocation,
    ...(finished ? {} : { nextStep: nextStepInstruction(profile, clarificationPending) }),
  });
  const messages = withState(await conversationForAi(database, user.id), state);
  const paragraphs: string[] = [];
  let menuUrl: string | undefined;
  let menuWish: string | undefined;
  let placeList: ShownPlace[] | undefined;
  let pickedPlaceId: string | undefined;
  let placeProblem: string | undefined;
  let ordered = false;
  let usage: AiUsage | undefined;

  for (let call = 0; call < MAX_AI_CALLS_PER_TURN; call++) {
    const response = await ai.respond({ ...request, messages }, (textSoFar) =>
      onText?.(joinParagraphs([...paragraphs, withoutLeakedToolCalls(textSoFar)])),
    );
    usage = response.usage ?? usage;
    const visibleText = withoutLeakedToolCalls(response.text).trim();
    if (visibleText) paragraphs.push(visibleText);
    if (response.toolCalls.length === 0) break;

    messages.push({
      role: "assistant",
      content: response.replay ?? [
        ...(response.text ? [{ type: "text" as const, text: response.text }] : []),
        ...response.toolCalls.map((toolCall) => ({ type: "tool_call" as const, ...toolCall })),
      ],
    });
    const results: AiContent[] = [];
    const answer = (toolCallId: string, content: string, isError = false) =>
      results.push({ type: "tool_result", toolCallId, content, isError });
    for (const toolCall of response.toolCalls) {
      switch (toolCall.name) {
        case MENU_RECEIVED_TOOL.name: {
          menuUrl ??= parseMenuUrl(toolCall.input);
          if (menuUrl) answer(toolCall.id, "The app will answer the menu.");
          else answer(toolCall.id, "That is not a valid link.", true);
          break;
        }
        case RECOMMEND_FROM_MENU_TOOL.name: {
          const wish = parseMenuWish(toolCall.input);
          if (!menu) answer(toolCall.id, "There is no current Menu.", true);
          else if (!wish) answer(toolCall.id, "The wish is missing.", true);
          else {
            menuWish ??= wish;
            answer(toolCall.id, "The app will answer with a Recommendation.");
          }
          break;
        }
        case FIND_PLACE_TOOL.name: {
          const query = parsePlaceQuery(toolCall.input);
          if (!query) {
            answer(toolCall.id, "The Place is missing.", true);
          } else if (!query.near && !recentLocation) {
            answer(
              toolCall.id,
              "I don't know where the User is. Ask them in one short question which city, area or street the Place is in (a country alone isn't enough).",
              true,
            );
          } else {
            const search = await helpers.findPlaces(query);
            if ("problem" in search) {
              placeProblem = search.fallback;
              answer(toolCall.id, search.problem, true);
            } else {
              placeList = search.found;
              answer(toolCall.id, foundPlacesResult(search.found));
            }
          }
          break;
        }
        case ORDER_PLACE_LIST_TOOL.name: {
          if (!placeList) answer(toolCall.id, "Call find_place first.", true);
          else {
            placeList = inOrder(placeList, (toolCall.input as { placeIds?: unknown })?.placeIds);
            ordered = true;
            answer(toolCall.id, "Done.");
          }
          break;
        }
        case PICK_PLACE_TOOL.name: {
          const placeId = parsePickedPlace(toolCall.input);
          const listed = (await lastPlaceList(database, user.id))?.places ?? [];
          if (placeId && listed.some((place) => place.id === placeId)) {
            pickedPlaceId ??= placeId;
            answer(toolCall.id, "The app shows the Place Card now.");
          } else {
            answer(
              toolCall.id,
              "That Place isn't in a Place list from the last 3 hours. Tell the User you have no recent list to pick from, and ask them to name the Place or share their location.",
              true,
            );
          }
          break;
        }
        case OPEN_EARLIER_MENU_TOOL.name: {
          const place = parseEarlierMenuPlace(toolCall.input);
          const opened = place ? await helpers.openEarlierMenu(place) : { problem: "No Place." };
          if ("problem" in opened) answer(toolCall.id, opened.problem, true);
          else {
            menu = opened;
            answer(toolCall.id, currentMenuText(opened));
          }
          break;
        }
        case SAVE_PROFILE_TOOL.name: {
          const parsed = parseSaveProfileInput(toolCall.input);
          profile = await updateFoodProfile(database, user.id, parsed.changes);
          clarificationPending = parsed.needsClarification;
          answer(
            toolCall.id,
            [...parsed.problems, mode.progressNote(profile, clarificationPending)].join("\n"),
          );
          break;
        }
        default: {
          answer(toolCall.id, `Unknown tool ${toolCall.name}.`, true);
        }
      }
    }
    messages.push({ role: "user", content: results });
    if (menuUrl || menuWish || pickedPlaceId || (ordered && paragraphs.length > 0)) break;
  }
  return {
    profile,
    clarificationPending,
    text: joinParagraphs(paragraphs),
    menuUrl,
    menuWish,
    placeList,
    pickedPlaceId,
    placeProblem,
    request,
    usage,
  };
}

function withState(messages: AiMessage[], state: string): AiMessage[] {
  const stateText: AiContent = { type: "text", text: state };
  const last = messages.at(-1);
  if (last?.role === "user" && typeof last.content !== "string") {
    return [...messages.slice(0, -1), { role: "user", content: [...last.content, stateText] }];
  }
  return [...messages, { role: "user", content: [stateText] }];
}

function withoutLeakedToolCalls(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(SAVE_PROFILE_TOOL.name))
    .join("\n");
}

function joinParagraphs(paragraphs: string[]): string {
  return paragraphs.filter(Boolean).join(PARAGRAPH_BREAK);
}
