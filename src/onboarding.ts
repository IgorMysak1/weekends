import type { AiContent, AiMessage, AiProvider, AiTool, OnText } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { type FoodProfile, nextQuestions } from "./food-profile.js";
import {
  findFoodProfile,
  isClarificationPending,
  resetFoodProfile,
  setClarificationPending,
  updateFoodProfile,
} from "./food-profile-store.js";
import { foodProfileSummary, questionsText } from "./food-profile-text.js";
import {
  MENU_RECEIVED_TOOL,
  parseMenuUrl,
  parseMenuWish,
  RECOMMEND_FROM_MENU_TOOL,
} from "./menu-received-tool.js";
import { messagesFor } from "./messages.js";
import {
  appendOnboardingHistory,
  clearOnboardingHistory,
  loadOnboardingHistory,
} from "./onboarding-history.js";
import {
  type ActiveMenu,
  nextStepInstruction,
  onboardingSystemPrompt,
  profileChatSystemPrompt,
} from "./onboarding-prompt.js";
import { parseSaveProfileInput, SAVE_PROFILE_TOOL } from "./save-profile-tool.js";

const MAX_AI_CALLS_PER_TURN = 4;
const PARAGRAPH_BREAK = "\n\n";

export type OnboardingReply = { text: string; menuUrl?: string; menuWish?: string };

export async function startOnboarding(
  database: Database,
  user: User,
  trigger: string,
): Promise<OnboardingReply | null> {
  const next = nextQuestions(await findFoodProfile(database, user.id));
  if (!next) return null;
  const text = questionsText(next, user.languageCode);
  await appendOnboardingHistory(database, user.id, [
    { role: "user", content: trigger },
    { role: "assistant", content: text },
  ]);
  return { text };
}

export async function currentQuestions(
  database: Database,
  user: User,
): Promise<string | undefined> {
  const next = nextQuestions(await findFoodProfile(database, user.id));
  return next ? questionsText(next, user.languageCode) : undefined;
}

export async function restartOnboarding(database: Database, user: User): Promise<OnboardingReply> {
  await resetFoodProfile(database, user.id);
  await clearOnboardingHistory(database, user.id);
  const questions = await startOnboarding(database, user, "/reset");
  if (!questions) throw new Error("A cleared Food Profile can't be complete");
  return questions;
}

export async function answerDuringOnboarding(
  database: Database,
  ai: AiProvider,
  user: User,
  text: string,
  onText?: OnText,
): Promise<OnboardingReply> {
  const wasPending = await isClarificationPending(database, user.id);
  const turn = await runProfileTurn({
    database,
    ai,
    user,
    messages: [
      ...(await loadOnboardingHistory(database, user.id)),
      { role: "user", content: text },
    ],
    clarificationPending: wasPending,
    systemPrompt: (profile, clarificationPending) =>
      onboardingSystemPrompt(profile, clarificationPending, user.languageCode),
    progressNote: (profile, clarificationPending) =>
      `Saved.\n${nextStepInstruction(profile, clarificationPending)}`,
    onText,
  });
  if (turn.menuUrl) return { text: turn.text, menuUrl: turn.menuUrl };

  const next = nextQuestions(turn.profile);
  const waitingForFollowUp = turn.clarificationPending && Boolean(turn.text);
  if (waitingForFollowUp !== wasPending) {
    await setClarificationPending(database, user.id, waitingForFollowUp);
  }
  if (!next && !waitingForFollowUp) {
    await clearOnboardingHistory(database, user.id);
    return {
      text: joinParagraphs([turn.text, foodProfileSummary(turn.profile, user.languageCode)]),
    };
  }
  const reply = turn.text || (next ? questionsText(next, user.languageCode) : "");
  await appendOnboardingHistory(database, user.id, [
    { role: "user", content: text },
    { role: "assistant", content: reply },
  ]);
  return { text: reply };
}

export async function answerAfterOnboarding(
  database: Database,
  ai: AiProvider,
  user: User,
  text: string,
  onText?: OnText,
  activeMenu?: ActiveMenu,
): Promise<OnboardingReply> {
  const turn = await runProfileTurn({
    database,
    ai,
    user,
    messages: [...(activeMenu?.history ?? []), { role: "user", content: text }],
    clarificationPending: false,
    tools: activeMenu ? [RECOMMEND_FROM_MENU_TOOL] : [],
    systemPrompt: (profile) => profileChatSystemPrompt(profile, user.languageCode, activeMenu),
    progressNote: () => "Saved. Now confirm briefly what changed.",
    onText,
  });
  if (turn.menuUrl) return { text: turn.text, menuUrl: turn.menuUrl };
  if (turn.menuWish) return { text: turn.text, menuWish: turn.menuWish };
  return { text: turn.text || messagesFor(user.languageCode).onboarding.askForMenu };
}

type ProfileTurn = {
  database: Database;
  ai: AiProvider;
  user: User;
  messages: AiMessage[];
  clarificationPending: boolean;
  tools?: AiTool[];
  systemPrompt: (profile: FoodProfile, clarificationPending: boolean) => string;
  progressNote: (profile: FoodProfile, clarificationPending: boolean) => string;
  onText?: OnText;
};

type TurnResult = {
  profile: FoodProfile;
  clarificationPending: boolean;
  text: string;
  menuUrl?: string;
  menuWish?: string;
};

async function runProfileTurn({
  database,
  ai,
  user,
  messages,
  clarificationPending: pendingAtStart,
  tools = [],
  systemPrompt,
  progressNote,
  onText,
}: ProfileTurn): Promise<TurnResult> {
  let profile = await findFoodProfile(database, user.id);
  let clarificationPending = pendingAtStart;
  const system = systemPrompt(profile, clarificationPending);
  const paragraphs: string[] = [];
  let menuUrl: string | undefined;
  let menuWish: string | undefined;

  for (let call = 0; call < MAX_AI_CALLS_PER_TURN; call++) {
    const response = await ai.respond(
      {
        system,
        messages,
        tools: [SAVE_PROFILE_TOOL, MENU_RECEIVED_TOOL, ...tools],
      },
      (textSoFar) => onText?.(joinParagraphs([...paragraphs, withoutLeakedToolCalls(textSoFar)])),
    );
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
    for (const toolCall of response.toolCalls) {
      if (toolCall.name === MENU_RECEIVED_TOOL.name) {
        menuUrl ??= parseMenuUrl(toolCall.input);
        results.push({
          type: "tool_result",
          toolCallId: toolCall.id,
          content: menuUrl ? "The app will answer the menu." : "That is not a valid link.",
          isError: !menuUrl,
        });
        continue;
      }
      if (toolCall.name === RECOMMEND_FROM_MENU_TOOL.name) {
        menuWish ??= parseMenuWish(toolCall.input);
        results.push({
          type: "tool_result",
          toolCallId: toolCall.id,
          content: menuWish ? "The app will answer with a Recommendation." : "The wish is missing.",
          isError: !menuWish,
        });
        continue;
      }
      if (toolCall.name !== SAVE_PROFILE_TOOL.name) {
        results.push({
          type: "tool_result",
          toolCallId: toolCall.id,
          content: `Unknown tool ${toolCall.name}.`,
          isError: true,
        });
        continue;
      }
      const parsed = parseSaveProfileInput(toolCall.input);
      profile = await updateFoodProfile(database, user.id, parsed.changes);
      clarificationPending = parsed.needsClarification;
      results.push({
        type: "tool_result",
        toolCallId: toolCall.id,
        content: [...parsed.problems, progressNote(profile, clarificationPending)].join("\n"),
      });
    }
    messages.push({ role: "user", content: results });
    if (menuUrl || menuWish) break;
  }
  return { profile, clarificationPending, text: joinParagraphs(paragraphs), menuUrl, menuWish };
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
