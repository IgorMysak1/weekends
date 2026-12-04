import type { BotFullInfo, Update, User as TelegramUser } from "grammy/types";
import type { AiProvider } from "../src/ai-provider.js";
import { createAlbumCollector } from "../src/album-collector.js";
import { createBackgroundTasks } from "../src/background-tasks.js";
import { createBot } from "../src/bot.js";
import type { HeldLocation } from "../src/conversation-state.js";
import type { Menu } from "../src/menu.js";
import type { Coordinates, PlacesClient } from "../src/places.js";
import { sweepInactiveUsers } from "../src/inactivity-sweep.js";
import type { Transcriber } from "../src/transcriber.js";
import { testDatabase } from "./database.js";
import { scriptedAi } from "./fake-ai.js";
import { fakePlaces } from "./fake-places.js";

type ApiCall = { method: string; payload: Record<string, unknown> };

const botInfo = {
  id: 1,
  is_bot: true,
  first_name: "Weekends Test",
  username: "weekends_test_bot",
} as BotFullInfo;

export type ServedFile = { contentType: string; body: Uint8Array };

export function createTestBot({
  ai = scriptedAi(),
  pages = {},
  transcriber,
  places = fakePlaces(),
  blockedChats = [],
}: {
  ai?: AiProvider;
  pages?: Record<string, string | Uint8Array | ServedFile>;
  transcriber?: Transcriber;
  places?: PlacesClient;
  blockedChats?: number[];
} = {}) {
  const calls: ApiCall[] = [];
  const fetchedPages: string[] = [];
  const albums = createAlbumCollector(ALBUM_WAIT_MILLISECONDS);
  const menuPreparations = createBackgroundTasks<Menu>();
  const compactions = createBackgroundTasks<void>();
  const locations = new Map<number, HeldLocation>();
  const bot = createBot({
    token: "test-token",
    database: testDatabase(),
    botInfo,
    ai,
    places,
    draftUpdateIntervalMilliseconds: 0,
    albums,
    menuPreparations,
    compactions,
    locations,
    transcriber,
    downloadFile: async (fileId) => Buffer.from(`file:${fileId}`),
    fetchPage: async (url) => {
      fetchedPages.push(String(url));
      const page = pages[String(url)];
      if (page === undefined) return new Response("Not found", { status: 404 });
      if (typeof page === "object" && "contentType" in page) {
        return new Response(new Uint8Array(page.body), {
          headers: { "content-type": page.contentType },
        });
      }
      if (typeof page !== "string") {
        return new Response(new Uint8Array(page), { headers: { "content-type": "image/png" } });
      }
      return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });

  bot.api.config.use(async (_previous, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (blockedChats.includes(Number((payload as { chat_id?: unknown }).chat_id))) {
      return {
        ok: false,
        error_code: 403,
        description: "Forbidden: bot was blocked by the user",
      } as never;
    }
    if (hasBrokenHtml(payload as Record<string, unknown>)) {
      return {
        ok: false,
        error_code: 400,
        description: "Bad Request: can't parse entities",
      } as never;
    }
    return { ok: true, result: fakeResult(method, payload) } as never;
  });

  let nextUpdateId = 1;
  return {
    calls,
    fetchedPages,
    settle: async () => {
      await albums.idle();
      await menuPreparations.idle();
      await compactions.idle();
    },
    sweep: () =>
      sweepInactiveUsers(testDatabase(), (telegramId, text) =>
        bot.api.sendMessage(telegramId, text),
      ),
    agedLocations: async (minutes: number) => {
      for (const location of locations.values()) location.sharedAt -= minutes * 60_000;
    },
    sendUpdate: (update: Omit<Update, "update_id">) =>
      bot.handleUpdate({ update_id: nextUpdateId++, ...update }),
  };
}

function hasBrokenHtml(payload: Record<string, unknown>): boolean {
  if (payload.parse_mode !== "HTML" || typeof payload.text !== "string") return false;
  const text = payload.text;
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  return ["b", "i"].some(
    (tag) => count(new RegExp(`<${tag}>`, "g")) !== count(new RegExp(`</${tag}>`, "g")),
  );
}

function fakeResult(method: string, payload: unknown): unknown {
  if (method === "sendMessage") {
    const message = payload as { chat_id: number; text: string };
    return {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: message.chat_id, type: "private" },
      text: message.text,
    };
  }
  return true;
}

const ALBUM_WAIT_MILLISECONDS = 30;

let nextMessageId = 1;
type Sender = Omit<TelegramUser, "is_bot">;

export const ann: Sender = { id: 42, first_name: "Ann" };

export function textUpdate(text: string, from: Sender = ann) {
  return {
    message: {
      message_id: nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      chat: { id: from.id, type: "private" as const, first_name: from.first_name },
      from: { ...from, is_bot: false },
      text,
    },
  };
}

export function commandUpdate(command: string, from: Sender = ann) {
  const update = textUpdate(`/${command}`, from);
  return {
    message: {
      ...update.message,
      entities: [{ type: "bot_command" as const, offset: 0, length: command.length + 1 }],
    },
  };
}

export function sentTexts(bot: ReturnType<typeof createTestBot>) {
  return bot.calls.filter((call) => call.method === "sendMessage").map((call) => call.payload.text);
}

function messageWithoutText(from: Sender) {
  const { text: _text, ...message } = textUpdate("", from).message;
  return message;
}

export function photoUpdate(
  from: Sender = ann,
  {
    fileId = "photo-file",
    mediaGroupId,
    caption,
  }: { fileId?: string; mediaGroupId?: string; caption?: string } = {},
) {
  return {
    message: {
      ...messageWithoutText(from),
      photo: [
        { file_id: `${fileId}-small`, file_unique_id: `${fileId}-small`, width: 90, height: 60 },
        { file_id: fileId, file_unique_id: fileId, width: 1280, height: 960 },
      ],
      ...(mediaGroupId ? { media_group_id: mediaGroupId } : {}),
      ...(caption ? { caption } : {}),
    },
  };
}

export function voiceUpdate(from: Sender = ann, { fileId = "voice-file" } = {}) {
  return {
    message: {
      ...messageWithoutText(from),
      voice: { file_id: fileId, file_unique_id: fileId, duration: 3, mime_type: "audio/ogg" },
    },
  };
}

export function locationUpdate(location: Coordinates, from: Sender = ann) {
  return { message: { ...messageWithoutText(from), location } };
}

export function documentUpdate(
  from: Sender = ann,
  { fileId = "document-file", mimeType = "application/pdf" } = {},
) {
  return {
    message: {
      ...messageWithoutText(from),
      document: { file_id: fileId, file_unique_id: fileId, mime_type: mimeType },
    },
  };
}

export function stickerUpdate(from: Sender = ann) {
  return {
    message: {
      ...messageWithoutText(from),
      sticker: {
        file_id: "sticker-file",
        file_unique_id: "sticker-unique",
        type: "regular" as const,
        width: 512,
        height: 512,
        is_animated: false,
        is_video: false,
      },
    },
  };
}

export function buttonTapUpdate(data: string, from: Sender = ann) {
  return {
    callback_query: {
      id: `callback-${nextMessageId}`,
      from: { ...from, is_bot: false },
      chat_instance: "chat-instance",
      data,
      message: {
        ...messageWithoutText(from),
        text: "Are you sure?",
        from: { id: 1, is_bot: true, first_name: "Weekends Test" },
      },
    },
  };
}

export function buttonsOf(call: { payload: Record<string, unknown> } | undefined) {
  const markup = call?.payload.reply_markup as
    | { inline_keyboard: { text: string; callback_data: string }[][] }
    | undefined;
  return markup?.inline_keyboard.flat() ?? [];
}
