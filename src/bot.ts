import { Bot, type Context, matchFilter } from "grammy";
import type { BotFullInfo } from "grammy/types";
import type { AiProvider } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { isComplete } from "./food-profile.js";
import { findFoodProfile } from "./food-profile-store.js";
import { foodProfileText } from "./food-profile-text.js";
import { messagesFor } from "./messages.js";
import { answerDuringOnboarding, restartOnboarding, startOnboarding } from "./onboarding.js";
import { startReplyDraft } from "./reply-draft.js";
import { findOrCreateUser } from "./users.js";

export type BotContext = Context & { user: User };

export type BotDependencies = {
  token: string;
  database: Database;
  botInfo?: BotFullInfo;
  ai: AiProvider;
  draftUpdateIntervalMilliseconds?: number;
};

const DEFAULT_DRAFT_UPDATE_INTERVAL_MILLISECONDS = 600;

export function createBot({
  token,
  database,
  botInfo,
  ai,
  draftUpdateIntervalMilliseconds = DEFAULT_DRAFT_UPDATE_INTERVAL_MILLISECONDS,
}: BotDependencies): Bot<BotContext> {
  const bot = new Bot<BotContext>(token, { botInfo });

  bot.use(async (context, next) => {
    if (!context.from) return;
    context.user = await findOrCreateUser(database, context.from);
    await next();
  });

  bot.command("start", async (context) => {
    await context.reply(messagesFor(context.user.languageCode).greeting(context.user.firstName));
    const question = await startOnboarding(database, context.user, "/start");
    if (question) await context.reply(question.text);
  });
  bot.command("profile", async (context) =>
    context.reply(
      foodProfileText(await findFoodProfile(database, context.user.id), context.user.languageCode),
    ),
  );
  bot.command("reset", async (context) => {
    const question = await restartOnboarding(database, context.user);
    await context.reply(messagesFor(context.user.languageCode).foodProfile.cleared);
    await context.reply(question.text);
  });
  bot.on("message:text", async (context) => {
    const profile = await findFoodProfile(database, context.user.id);
    if (isComplete(profile)) {
      await context.reply(messagesFor(context.user.languageCode).onboarding.askForMenu);
      return;
    }
    const draft = startReplyDraft(
      context.api,
      context.chat.id,
      context.message.message_id,
      draftUpdateIntervalMilliseconds,
    );
    const reply = await answerDuringOnboarding(
      database,
      ai,
      context.user,
      context.message.text,
      (textSoFar) => draft.update(textSoFar),
    ).catch((error: unknown) => {
      console.error("Onboarding turn failed", error);
      return { text: messagesFor(context.user.languageCode).somethingWentWrong };
    });
    await draft.finish();
    await context.reply(reply.text);
  });
  bot
    .on("message")
    .drop(matchFilter(["message:photo", "message:document", "message:voice"]), (context) =>
      context.reply(messagesFor(context.user.languageCode).unsupportedMessageHint),
    );
  return bot;
}
