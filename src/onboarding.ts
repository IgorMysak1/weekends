import type { AiContent, AiMessage, AiProvider, OnText } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { type FoodProfile, isComplete, missingFields, nextQuestions } from "./food-profile.js";
import { findFoodProfile, resetFoodProfile, updateFoodProfile } from "./food-profile-store.js";
import { foodProfileSummary, questionsText } from "./food-profile-text.js";
import { messagesFor } from "./messages.js";
import {
  appendOnboardingHistory,
  clearOnboardingHistory,
  loadOnboardingHistory,
} from "./onboarding-history.js";
import { onboardingSystemPrompt, profileChatSystemPrompt } from "./onboarding-prompt.js";
import { parseSaveProfileInput, SAVE_PROFILE_TOOL } from "./save-profile-tool.js";

const MAX_AI_CALLS_PER_TURN = 4;
const PARAGRAPH_BREAK = "\n\n";

export type OnboardingReply = { text: string };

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
  const turn = await runProfileTurn({
    database,
    ai,
    user,
    messages: [
      ...(await loadOnboardingHistory(database, user.id)),
      { role: "user", content: text },
    ],
    systemPrompt: (profile) => onboardingSystemPrompt(profile, user.languageCode),
    onText,
  });

  const next = nextQuestions(turn.profile);
  if (!next) {
    await clearOnboardingHistory(database, user.id);
    return {
      text: joinParagraphs([turn.text, foodProfileSummary(turn.profile, user.languageCode)]),
    };
  }
  const reply = turn.text || questionsText(next, user.languageCode);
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
): Promise<OnboardingReply> {
  const turn = await runProfileTurn({
    database,
    ai,
    user,
    messages: [{ role: "user", content: text }],
    systemPrompt: (profile) => profileChatSystemPrompt(profile, user.languageCode),
    onText,
  });
  return { text: turn.text || messagesFor(user.languageCode).onboarding.askForMenu };
}

type ProfileTurn = {
  database: Database;
  ai: AiProvider;
  user: User;
  messages: AiMessage[];
  systemPrompt: (profile: FoodProfile) => string;
  onText?: OnText;
};

async function runProfileTurn({
  database,
  ai,
  user,
  messages,
  systemPrompt,
  onText,
}: ProfileTurn): Promise<{ profile: FoodProfile; text: string }> {
  let profile = await findFoodProfile(database, user.id);
  const paragraphs: string[] = [];

  for (let call = 0; call < MAX_AI_CALLS_PER_TURN; call++) {
    const response = await ai.respond(
      { system: systemPrompt(profile), messages, tools: [SAVE_PROFILE_TOOL] },
      (textSoFar) => onText?.(joinParagraphs([...paragraphs, textSoFar])),
    );
    if (response.text) paragraphs.push(response.text);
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
      if (toolCall.name !== SAVE_PROFILE_TOOL.name) {
        results.push({
          type: "tool_result",
          toolCallId: toolCall.id,
          content: `Unknown tool ${toolCall.name}.`,
          isError: true,
        });
        continue;
      }
      const { changes, problems } = parseSaveProfileInput(toolCall.input);
      profile = await updateFoodProfile(database, user.id, changes);
      results.push({
        type: "tool_result",
        toolCallId: toolCall.id,
        content: [...problems, progressNote(profile)].join("\n"),
      });
    }
    messages.push({ role: "user", content: results });
  }
  return { profile, text: joinParagraphs(paragraphs) };
}

function joinParagraphs(paragraphs: string[]): string {
  return paragraphs.filter(Boolean).join(PARAGRAPH_BREAK);
}

function progressNote(profile: FoodProfile): string {
  if (isComplete(profile)) return "Saved. The Food Profile is now complete.";
  return `Saved. Still missing: ${missingFields(profile).join(", ")}.`;
}
