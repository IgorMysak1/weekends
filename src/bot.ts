import { Bot, type Context, matchFilter } from "grammy";
import type { BotFullInfo } from "grammy/types";
import type { AiProvider } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import type { User } from "./database/schema.js";
import { isComplete } from "./food-profile.js";
import { findFoodProfile } from "./food-profile-store.js";
import { foodProfileText } from "./food-profile-text.js";
import { messagesFor } from "./messages.js";
import {
  answerDuringOnboarding,
  answerWithButton,
  type OnboardingReply,
  restartOnboarding,
  startOnboarding,
} from "./onboarding.js";
import { PROFILE_BUTTON_PATTERN, parseProfileButton, profileButtons } from "./profile-buttons.js";
import { findOrCreateUser } from "./users.js";

export type BotContext = Context & { user: User };

export type BotDependencies = {
  token: string;
  database: Database;
  botInfo?: BotFullInfo;
  ai: AiProvider;
};

export function createBot({ token, database, botInfo, ai }: BotDependencies): Bot<BotContext> {
  const bot = new Bot<BotContext>(token, { botInfo });

  bot.use(async (context, next) => {
    if (!context.from) return;
    context.user = await findOrCreateUser(database, context.from);
    await next();
  });

  bot.command("start", async (context) => {
    await context.reply(messagesFor(context.user.languageCode).greeting(context.user.firstName));
    const question = await startOnboarding(database, context.user, "/start");
    if (question) await sendOnboardingReply(context, question);
  });
  bot.command("profile", async (context) =>
    context.reply(
      foodProfileText(await findFoodProfile(database, context.user.id), context.user.languageCode),
    ),
  );
  bot.command("reset", async (context) => {
    const question = await restartOnboarding(database, context.user);
    await context.reply(messagesFor(context.user.languageCode).foodProfile.cleared);
    await sendOnboardingReply(context, question);
  });
  bot.callbackQuery(PROFILE_BUTTON_PATTERN, async (context) => {
    await context.answerCallbackQuery();
    const choice = parseProfileButton(context.callbackQuery.data, context.user.languageCode);
    if (!choice) return;
    await context.editMessageReplyMarkup().catch(() => {});
    const reply = await answerWithButton(database, context.user, choice);
    if (reply) await sendOnboardingReply(context, reply);
  });
  bot.on("message:text", async (context) => {
    const profile = await findFoodProfile(database, context.user.id);
    if (isComplete(profile)) {
      await context.reply(messagesFor(context.user.languageCode).onboarding.askForMenu);
      return;
    }
    const reply = await whileTyping(context, () =>
      answerDuringOnboarding(database, ai, context.user, context.message.text),
    ).catch((error: unknown) => {
      console.error("Onboarding turn failed", error);
      return {
        text: messagesFor(context.user.languageCode).somethingWentWrong,
        buttonField: null,
      };
    });
    await sendOnboardingReply(context, reply);
  });
  bot
    .on("message")
    .drop(matchFilter(["message:photo", "message:document", "message:voice"]), (context) =>
      context.reply(messagesFor(context.user.languageCode).unsupportedMessageHint),
    );
  return bot;
}

function sendOnboardingReply(context: BotContext, reply: OnboardingReply) {
  return context.reply(reply.text, {
    reply_markup: reply.buttonField
      ? profileButtons(reply.buttonField, context.user.languageCode)
      : undefined,
  });
}

const TYPING_REFRESH_MILLISECONDS = 4500;

async function whileTyping<Result>(
  context: BotContext,
  work: () => Promise<Result>,
): Promise<Result> {
  const showTyping = () => context.replyWithChatAction("typing").catch(() => {});
  await showTyping();
  const timer = setInterval(showTyping, TYPING_REFRESH_MILLISECONDS);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
