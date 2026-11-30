import { Bot, type Context, GrammyError, InlineKeyboard, matchFilter } from "grammy";
import type { BotFullInfo } from "grammy/types";
import type { AiProvider, OnText } from "./ai-provider.js";
import { type AlbumCollector, createAlbumCollector } from "./album-collector.js";
import type { Database } from "./database/client.js";
import type { MenuSession, User } from "./database/schema.js";
import { findFoodProfile, isOnboardingFinished } from "./food-profile-store.js";
import { foodProfileText } from "./food-profile-text.js";
import { htmlToPlainText } from "./html.js";
import { findActiveMenuSession, findMenuSession, type NewMenu, saveMenu } from "./menu-sessions.js";
import { messagesFor } from "./messages.js";
import {
  answerAfterOnboarding,
  answerDuringOnboarding,
  restartOnboarding,
  startOnboarding,
} from "./onboarding.js";
import { type FetchPage, readMenuSite } from "./menu-site.js";
import { type DownloadFile, recommend } from "./recommendation.js";
import { startReplyDraft } from "./reply-draft.js";
import { splitMessage } from "./split-message.js";
import { findOrCreateUser } from "./users.js";

export type BotContext = Context & { user: User };

export type BotDependencies = {
  token: string;
  database: Database;
  botInfo?: BotFullInfo;
  ai: AiProvider;
  draftUpdateIntervalMilliseconds?: number;
  albums?: AlbumCollector;
  downloadFile?: DownloadFile;
  fetchPage?: FetchPage;
};

const DEFAULT_DRAFT_UPDATE_INTERVAL_MILLISECONDS = 600;
const ALBUM_WAIT_MILLISECONDS = 1500;

export function createBot({
  token,
  database,
  botInfo,
  ai,
  draftUpdateIntervalMilliseconds = DEFAULT_DRAFT_UPDATE_INTERVAL_MILLISECONDS,
  albums = createAlbumCollector(ALBUM_WAIT_MILLISECONDS),
  downloadFile,
  fetchPage = fetch,
}: BotDependencies): Bot<BotContext> {
  const bot = new Bot<BotContext>(token, { botInfo });
  const download: DownloadFile =
    downloadFile ??
    (async (fileId) => {
      const file = await bot.api.getFile(fileId);
      const response = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
      if (!response.ok) throw new Error(`Could not download Telegram file ${fileId}`);
      return new Uint8Array(await response.arrayBuffer());
    });

  const replyWithDraft = async (
    context: BotContext,
    answer: (onText: OnText) => Promise<{ text: string }>,
  ) => {
    const messages = messagesFor(context.user.languageCode);
    const draft = startReplyDraft(
      context.api,
      context.chat?.id ?? context.user.telegramId,
      context.msgId ?? 1,
      {
        placeholder: messages.thinking,
        updateIntervalMilliseconds: draftUpdateIntervalMilliseconds,
      },
    );
    const reply = await answer((textSoFar) => draft.update(textSoFar)).catch((error: unknown) => {
      console.error("AI turn failed", error);
      return { text: messages.somethingWentWrong };
    });
    await draft.finish();
    await replyHtml(context, reply.text);
  };

  const recommendMenu = (context: BotContext, session: MenuSession, onText: OnText) =>
    recommend({
      database,
      ai,
      user: context.user,
      session,
      downloadFile: download,
      readPage: (url) => readMenuSite(url, fetchPage),
      onText,
    });

  const menuReply = async (context: BotContext, session: MenuSession, onText: OnText) =>
    session.pending
      ? { text: messagesFor(context.user.languageCode).menu.savedForLater }
      : recommendMenu(context, session, onText);

  const receiveMenu = async (context: BotContext, menu: NewMenu) => {
    const pending = !(await isOnboardingFinished(database, context.user.id));
    const session = await saveMenu(database, context.user.id, menu, { pending });
    if (menu.source === "photos" && menu.mediaGroupId) {
      albums.collect(`${context.user.id}:${menu.mediaGroupId}`, async () => {
        const album = await findMenuSession(database, session.id);
        if (album) await replyWithDraft(context, (onText) => menuReply(context, album, onText));
      });
      return;
    }
    await replyWithDraft(context, (onText) => menuReply(context, session, onText));
  };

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
    const messages = messagesFor(context.user.languageCode).reset;
    await replyHtml(context, messages.question, {
      reply_markup: new InlineKeyboard()
        .text(messages.confirmButton, "reset:confirm")
        .row()
        .text(messages.cancelButton, "reset:cancel")
        .row()
        .text(messages.checkProfileButton, "reset:profile"),
    });
  });
  bot.callbackQuery(/^reset:(confirm|cancel|profile)$/, async (context) => {
    await context.answerCallbackQuery();
    await context.editMessageReplyMarkup().catch(() => {});
    const messages = messagesFor(context.user.languageCode);
    const choice = context.match[1];
    if (choice === "confirm") {
      const questions = await restartOnboarding(database, context.user);
      await replyHtml(context, messages.foodProfile.cleared);
      await replyHtml(context, questions.text);
    } else if (choice === "cancel") {
      await replyHtml(context, messages.reset.kept);
    } else {
      const profile = await findFoodProfile(database, context.user.id);
      await replyHtml(context, foodProfileText(profile, context.user.languageCode));
    }
  });
  bot.on("message:text", async (context) => {
    const text = context.message.text;
    const finished = await isOnboardingFinished(database, context.user.id);
    const answer = finished ? answerAfterOnboarding : answerDuringOnboarding;
    await replyWithDraft(context, async (onText) => {
      const reply = await answer(database, ai, context.user, text, onText);
      if (!reply.menuUrl) return reply;
      const session = await saveMenu(
        database,
        context.user.id,
        { source: "url", url: reply.menuUrl, note: text },
        { pending: !(await isOnboardingFinished(database, context.user.id)) },
      );
      return menuReply(context, session, onText);
    });
    if (finished || !(await isOnboardingFinished(database, context.user.id))) return;
    const pendingMenu = await findActiveMenuSession(database, context.user.id);
    if (pendingMenu?.pending) {
      await replyWithDraft(context, (onText) => recommendMenu(context, pendingMenu, onText));
    }
  });
  bot.on("message:photo", async (context) => {
    const photo = context.message.photo.at(-1);
    if (!photo) return;
    await receiveMenu(context, {
      source: "photos",
      fileId: photo.file_id,
      mediaGroupId: context.message.media_group_id,
      note: context.message.caption,
    });
  });
  bot
    .on("message")
    .drop(matchFilter("message:voice"), (context) =>
      replyHtml(context, messagesFor(context.user.languageCode).unsupportedMessageHint),
    );
  return bot;
}

async function replyHtml(
  context: BotContext,
  html: string,
  { reply_markup }: { reply_markup?: InlineKeyboard } = {},
) {
  const parts = splitMessage(html);
  for (const [index, part] of parts.entries()) {
    await replyHtmlPart(context, part, index === parts.length - 1 ? reply_markup : undefined);
  }
}

async function replyHtmlPart(context: BotContext, html: string, reply_markup?: InlineKeyboard) {
  try {
    return await context.reply(html, { parse_mode: "HTML", reply_markup });
  } catch (error) {
    if (!(error instanceof GrammyError) || error.error_code !== 400) throw error;
    console.error("Telegram rejected the HTML, sending plain text instead", error.description);
    return context.reply(htmlToPlainText(html), { reply_markup });
  }
}
