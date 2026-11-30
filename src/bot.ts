import { Bot, type Context, GrammyError, matchFilter } from "grammy";
import type { BotFullInfo } from "grammy/types";
import type { AiProvider } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { isComplete } from "./food-profile.js";
import { findFoodProfile } from "./food-profile-store.js";
import { foodProfileText } from "./food-profile-text.js";
import { htmlToPlainText } from "./html.js";
import { messagesFor } from "./messages.js";
import {
  answerAfterOnboarding,
  answerDuringOnboarding,
  restartOnboarding,
  startOnboarding,
} from "./onboarding.js";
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
    await replyHtml(
      context,
      messagesFor(context.user.languageCode).greeting(context.user.firstName),
    );
    const questions = await startOnboarding(database, context.user, "/start");
    if (questions) await replyHtml(context, questions.text);
  });
  bot.command("profile", async (context) =>
    replyHtml(
      context,
      foodProfileText(await findFoodProfile(database, context.user.id), context.user.languageCode),
    ),
  );
  bot.command("reset", async (context) => {
    const questions = await restartOnboarding(database, context.user);
    await replyHtml(context, messagesFor(context.user.languageCode).foodProfile.cleared);
    await replyHtml(context, questions.text);
  });
  bot.on("message:text", async (context) => {
    const messages = messagesFor(context.user.languageCode);
    const answer = isComplete(await findFoodProfile(database, context.user.id))
      ? answerAfterOnboarding
      : answerDuringOnboarding;
    const draft = startReplyDraft(context.api, context.chat.id, context.message.message_id, {
      placeholder: messages.thinking,
      updateIntervalMilliseconds: draftUpdateIntervalMilliseconds,
    });
    const reply = await answer(database, ai, context.user, context.message.text, (textSoFar) =>
      draft.update(textSoFar),
    ).catch((error: unknown) => {
      console.error("AI turn failed", error);
      return { text: messages.somethingWentWrong };
    });
    await draft.finish();
    await replyHtml(context, reply.text);
  });
  bot
    .on("message")
    .drop(matchFilter(["message:photo", "message:document", "message:voice"]), (context) =>
      replyHtml(context, messagesFor(context.user.languageCode).unsupportedMessageHint),
    );
  return bot;
}

async function replyHtml(context: BotContext, html: string) {
  try {
    return await context.reply(html, { parse_mode: "HTML" });
  } catch (error) {
    if (!(error instanceof GrammyError) || error.error_code !== 400) throw error;
    console.error("Telegram rejected the HTML, sending plain text instead", error.description);
    return context.reply(htmlToPlainText(html));
  }
}
