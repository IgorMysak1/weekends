import { sql } from "drizzle-orm";
import type { User as TelegramUser } from "grammy/types";
import type { Database } from "./database/client.js";
import { type User, users } from "./database/schema.js";

export async function findOrCreateUser(database: Database, from: TelegramUser): Promise<User> {
  const details = {
    username: from.username ?? null,
    firstName: from.first_name,
    languageCode: from.language_code ?? null,
  };
  const active = { lastActivityAt: sql`now()`, warnedAt: null };
  const [user] = await database
    .insert(users)
    .values({ telegramId: from.id, ...details })
    .onConflictDoUpdate({
      target: users.telegramId,
      set: { ...details, ...active, updatedAt: sql`now()` },
    })
    .returning();
  if (!user) throw new Error(`Could not save the User with Telegram ID ${from.id}`);
  return user;
}
