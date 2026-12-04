import { forgetConversation, recordInConversation } from "./conversation.js";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { nextQuestions } from "./food-profile.js";
import { findFoodProfile, resetFoodProfile } from "./food-profile-store.js";
import { questionsText } from "./food-profile-text.js";
import { forgetMenuSessions } from "./menu-sessions.js";

export async function startOnboarding(
  database: Database,
  user: User,
  trigger: string,
): Promise<string | null> {
  const next = nextQuestions(await findFoodProfile(database, user.id));
  if (!next) return null;
  const text = questionsText(next, user.languageCode);
  await recordInConversation(database, user.id, [
    { kind: "action", content: trigger },
    { kind: "reply", content: text },
  ]);
  return text;
}

export async function currentQuestions(
  database: Database,
  user: User,
): Promise<string | undefined> {
  const next = nextQuestions(await findFoodProfile(database, user.id));
  return next ? questionsText(next, user.languageCode) : undefined;
}

export async function restartOnboarding(database: Database, user: User): Promise<string> {
  await resetFoodProfile(database, user.id);
  await forgetConversation(database, user.id);
  await forgetMenuSessions(database, user.id);
  const questions = await startOnboarding(database, user, "/reset");
  if (!questions) throw new Error("A cleared Food Profile can't be complete");
  return questions;
}
