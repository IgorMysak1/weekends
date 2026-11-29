import { desc, eq } from "drizzle-orm";
import type { AiMessage } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import { onboardingMessages } from "./database/schema.js";

const HISTORY_LIMIT = 40;

export type OnboardingMessage = { role: "user" | "assistant"; content: string };

export async function loadOnboardingHistory(
  database: Database,
  userId: number,
): Promise<AiMessage[]> {
  const rows = await database
    .select({ role: onboardingMessages.role, content: onboardingMessages.content })
    .from(onboardingMessages)
    .where(eq(onboardingMessages.userId, userId))
    .orderBy(desc(onboardingMessages.id))
    .limit(HISTORY_LIMIT);
  const history = rows.toReversed();
  const firstUserMessage = history.findIndex((message) => message.role === "user");
  return firstUserMessage === -1 ? [] : history.slice(firstUserMessage);
}

export async function appendOnboardingHistory(
  database: Database,
  userId: number,
  messages: OnboardingMessage[],
): Promise<void> {
  if (messages.length === 0) return;
  await database
    .insert(onboardingMessages)
    .values(messages.map((message) => ({ userId, ...message })));
}

export async function clearOnboardingHistory(database: Database, userId: number): Promise<void> {
  await database.delete(onboardingMessages).where(eq(onboardingMessages.userId, userId));
}
