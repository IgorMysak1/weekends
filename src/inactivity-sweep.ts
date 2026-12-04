import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { deleteOldConversationEntries } from "./conversation.js";
import type { Database } from "./database/client.js";
import { users } from "./database/schema.js";
import { deleteOldMenuContent } from "./menu-sessions.js";
import { messagesFor } from "./messages.js";

export type SendWarning = (telegramId: number, text: string) => Promise<unknown>;

const SILENCE_BEFORE_WARNING = sql`now() - interval '30 days'`;
const SILENCE_AFTER_WARNING = sql`now() - interval '7 days'`;

export async function sweepInactiveUsers(database: Database, send: SendWarning): Promise<void> {
  await deleteOldConversationEntries(database);
  await deleteOldMenuContent(database);
  await warnSilentUsers(database, send);
  await database
    .delete(users)
    .where(
      and(
        isNotNull(users.warnedAt),
        lt(users.warnedAt, SILENCE_AFTER_WARNING),
        lt(users.lastActivityAt, users.warnedAt),
      ),
    );
}

async function warnSilentUsers(database: Database, send: SendWarning): Promise<void> {
  const silent = await database
    .select()
    .from(users)
    .where(and(isNull(users.warnedAt), lt(users.lastActivityAt, SILENCE_BEFORE_WARNING)));
  for (const user of silent) {
    await database
      .update(users)
      .set({ warnedAt: sql`now()` })
      .where(and(eq(users.id, user.id), isNull(users.warnedAt)));
    try {
      await send(user.telegramId, messagesFor(user.languageCode).inactivityWarning);
    } catch (error) {
      console.error(`Could not warn User ${user.id} before deleting their data`, error);
    }
  }
}
