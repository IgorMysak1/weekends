import { Bot, type Context, matchFilter } from "grammy";
import type { BotFullInfo } from "grammy/types";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { findFoodProfile, resetFoodProfile } from "./food-profile-store.js";
import { foodProfileText } from "./food-profile-text.js";
import { messagesFor } from "./messages.js";
import { findOrCreateUser } from "./users.js";

export type BotContext = Context & { user: User };

export type BotDependencies = {
  token: string;
  database: Database;
  botInfo?: BotFullInfo;
};

export function createBot({ token, database, botInfo }: BotDependencies): Bot<BotContext> {
  const bot = new Bot<BotContext>(token, { botInfo });

  bot.use(async (context, next) => {
    if (!context.from) return;
    context.user = await findOrCreateUser(database, context.from);
    await next();
  });

  bot.command("start", (context) =>
    context.reply(messagesFor(context.user.languageCode).greeting(context.user.firstName)),
  );
  bot.command("profile", async (context) =>
    context.reply(
      foodProfileText(await findFoodProfile(database, context.user.id), context.user.languageCode),
    ),
  );
  bot.command("reset", async (context) => {
    await resetFoodProfile(database, context.user.id);
    await context.reply(messagesFor(context.user.languageCode).foodProfile.cleared);
  });
  bot.on("message:text", (context) => context.reply("hello weekend"));
  bot
    .on("message")
    .drop(matchFilter(["message:photo", "message:document", "message:voice"]), (context) =>
      context.reply(messagesFor(context.user.languageCode).unsupportedMessageHint),
    );
  return bot;
}
