import { desc, eq } from "drizzle-orm";
import type { AiMessage } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import { sessionMessages } from "./database/schema.js";

const HISTORY_LIMIT = 30;

export type SessionMessage = { role: "user" | "assistant"; content: string };

export async function loadSessionHistory(
  database: Database,
  sessionId: number,
): Promise<AiMessage[]> {
  const rows = await database
    .select({ role: sessionMessages.role, content: sessionMessages.content })
    .from(sessionMessages)
    .where(eq(sessionMessages.sessionId, sessionId))
    .orderBy(desc(sessionMessages.id))
    .limit(HISTORY_LIMIT);
  const history = rows.toReversed();
  const firstUserMessage = history.findIndex((message) => message.role === "user");
  return firstUserMessage === -1 ? [] : history.slice(firstUserMessage);
}

export async function appendSessionHistory(
  database: Database,
  sessionId: number,
  messages: SessionMessage[],
): Promise<void> {
  const kept = messages.filter((message) => message.content.trim());
  if (kept.length === 0) return;
  await database.insert(sessionMessages).values(kept.map((message) => ({ sessionId, ...message })));
}
