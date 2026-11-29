import type { AiContent, AiMessage, AiProvider } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { type FoodProfile, isComplete, missingFields } from "./food-profile.js";
import { findFoodProfile, resetFoodProfile, updateFoodProfile } from "./food-profile-store.js";
import {
  appendOnboardingHistory,
  clearOnboardingHistory,
  loadOnboardingHistory,
} from "./onboarding-history.js";
import { messagesFor } from "./messages.js";
import { onboardingSystemPrompt } from "./onboarding-prompt.js";
import { type ButtonChoice, type ButtonField, buttonFieldFor } from "./profile-buttons.js";
import { parseSaveProfileInput, SAVE_PROFILE_TOOL } from "./save-profile-tool.js";

const MAX_AI_CALLS_PER_TURN = 4;

export type OnboardingReply = { text: string; buttonField: ButtonField | null };

export async function startOnboarding(
  database: Database,
  user: User,
  trigger: string,
): Promise<OnboardingReply | null> {
  const next = missingFields(await findFoodProfile(database, user.id))[0];
  if (!next) return null;
  const text = messagesFor(user.languageCode).onboarding.questions[next];
  await appendOnboardingHistory(database, user.id, [
    { role: "user", content: trigger },
    { role: "assistant", content: text },
  ]);
  return { text, buttonField: buttonFieldFor(next) };
}

export async function restartOnboarding(database: Database, user: User): Promise<OnboardingReply> {
  await resetFoodProfile(database, user.id);
  await clearOnboardingHistory(database, user.id);
  const question = await startOnboarding(database, user, "/reset");
  if (!question) throw new Error("A cleared Food Profile can't be complete");
  return question;
}

export async function answerWithButton(
  database: Database,
  user: User,
  choice: ButtonChoice,
): Promise<OnboardingReply | null> {
  const wasComplete = isComplete(await findFoodProfile(database, user.id));
  const profile = await updateFoodProfile(database, user.id, choice.changes);
  const next = missingFields(profile)[0];
  const messages = messagesFor(user.languageCode).onboarding;
  if (next) {
    const text = messages.questions[next];
    await appendOnboardingHistory(database, user.id, [
      { role: "user", content: choice.label },
      { role: "assistant", content: text },
    ]);
    return { text, buttonField: buttonFieldFor(next) };
  }
  if (wasComplete) return null;
  await clearOnboardingHistory(database, user.id);
  return { text: messages.done, buttonField: null };
}

export async function answerDuringOnboarding(
  database: Database,
  ai: AiProvider,
  user: User,
  text: string,
): Promise<OnboardingReply> {
  let profile = await findFoodProfile(database, user.id);
  const messages: AiMessage[] = [
    ...(await loadOnboardingHistory(database, user.id)),
    { role: "user", content: text },
  ];

  let reply = "";
  for (let call = 0; call < MAX_AI_CALLS_PER_TURN; call++) {
    const response = await ai.respond({
      system: onboardingSystemPrompt(profile, user.languageCode),
      messages,
      tools: [SAVE_PROFILE_TOOL],
    });
    reply = response.text;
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

  const next = missingFields(profile)[0];
  const fallbacks = messagesFor(user.languageCode).onboarding;
  if (!next) {
    await clearOnboardingHistory(database, user.id);
    return { text: reply || fallbacks.done, buttonField: null };
  }
  const question = reply || fallbacks.questions[next];
  await appendOnboardingHistory(database, user.id, [
    { role: "user", content: text },
    { role: "assistant", content: question },
  ]);
  return { text: question, buttonField: buttonFieldFor(next) };
}

function progressNote(profile: FoodProfile): string {
  if (isComplete(profile)) return "Saved. The Food Profile is now complete.";
  return `Saved. Still missing: ${missingFields(profile).join(", ")}.`;
}
