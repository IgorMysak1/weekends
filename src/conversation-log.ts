import { appendFileSync } from "node:fs";
import type { Bot, Context } from "grammy";
import type { Update } from "grammy/types";
import type { AiProvider, AiUsage } from "./ai-provider.js";
import type { PlacesClient } from "./places.js";
import type { Transcriber } from "./transcriber.js";

export type WriteLine = (line: string) => void;

const MAX_SHOWN_CHARACTERS = 600;
const QUIET_METHODS = new Set([
  "getUpdates",
  "getMe",
  "deleteWebhook",
  "setWebhook",
  "sendMessageDraft",
  "answerCallbackQuery",
  "getFile",
]);

export function conversationLogFile(path: string): WriteLine {
  return (line) => {
    const time = new Date().toTimeString().slice(0, 8);
    appendFileSync(path, `${time} ${line}\n`);
  };
}

export function updateLine(update: Update): string | undefined {
  const tap = update.callback_query;
  if (tap) return `→ ${tap.from.first_name} tapped: ${tap.data ?? "(no data)"}`;
  const message = update.message;
  if (!message) return undefined;
  const who = message.from?.first_name ?? "someone";
  if (message.text !== undefined) return `→ ${who}: ${message.text}`;
  if (message.location) return `→ ${who}: 📍 shared a location`;
  if (message.voice) return `→ ${who}: 🎙 voice message`;
  if (message.photo) return `→ ${who}: 🖼 photo${message.caption ? `: ${message.caption}` : ""}`;
  return `→ ${who}: (another kind of message)`;
}

export function apiCallLines(method: string, payload: Record<string, unknown>): string[] {
  if (QUIET_METHODS.has(method)) return [];
  const text = typeof payload.text === "string" ? payload.text : undefined;
  const lines =
    method === "sendMessage"
      ? [`← ${text ?? ""}`]
      : method === "editMessageText"
        ? [`← (edit) ${text ?? ""}`]
        : [`← ${method}`];
  return [...lines, ...buttonLines(payload.reply_markup)];
}

function buttonLines(markup: unknown): string[] {
  if (typeof markup !== "object" || markup === null) return [];
  const rows =
    (markup as { inline_keyboard?: unknown; keyboard?: unknown }).inline_keyboard ??
    (markup as { keyboard?: unknown }).keyboard;
  if (!Array.isArray(rows)) return [];
  return rows
    .flat()
    .map((button: { text?: string; callback_data?: string }) =>
      button.callback_data
        ? `   [${button.text} → ${button.callback_data}]`
        : `   [${button.text}]`,
    );
}

export function logBotConversation<C extends Context>(bot: Bot<C>, write: WriteLine): void {
  bot.use(async (context, next) => {
    const line = updateLine(context.update);
    if (line) write(line);
    await next();
  });
  bot.api.config.use((previous, method, payload, signal) => {
    for (const line of apiCallLines(method, payload as Record<string, unknown>)) write(line);
    return previous(method, payload, signal);
  });
}

export function loggedAi(ai: AiProvider, write: WriteLine): AiProvider {
  return {
    async respond(request, onText) {
      const response = await ai.respond(request, onText);
      for (const call of response.toolCalls) {
        write(`   🤖 ${call.name} ${shortened(JSON.stringify(call.input))}`);
      }
      if (response.text.trim()) write(`   🤖 says: ${shortened(response.text.trim())}`);
      if (response.usage) write(`   🤖 ${usageLine(response.usage)}`);
      return response;
    },
    async compact(request, instructions) {
      const compaction = await ai.compact(request, instructions);
      write(
        compaction
          ? `   🤖 compacted ${request.messages.length} messages into a summary`
          : "   🤖 compaction wrote no summary, the conversation stays as it is",
      );
      return compaction;
    },
  };
}

export function loggedPlaces(places: PlacesClient, write: WriteLine): PlacesClient {
  return {
    async nearby(search) {
      const found = await places.nearby(search);
      write(`   🗺 nearby search within ${search.radiusMeters} m: ${namesOf(found)}`);
      return found;
    },
    async byName(search) {
      const found = await places.byName(search);
      const near = search.near ? " near the held location" : "";
      write(`   🗺 text search "${search.query}"${near}: ${namesOf(found)}`);
      return found;
    },
    async details(placeId, languageCode) {
      const place = await places.details(placeId, languageCode);
      write(`   🗺 details of ${place.name}`);
      return place;
    },
    photo: (name, maxPixels) => places.photo(name, maxPixels),
  };
}

export function loggedTranscriber(transcriber: Transcriber, write: WriteLine): Transcriber {
  return {
    async transcribe(audio) {
      const text = await transcriber.transcribe(audio);
      write(`   🎙 heard: ${text}`);
      return text;
    },
  };
}

export function usageLine(usage: AiUsage): string {
  return `tokens: ${usage.inputTokens} in, ${usage.cacheReadTokens} read from cache, ${usage.cacheWriteTokens} written to cache, ${usage.outputTokens} out`;
}

function namesOf(found: { name: string }[]): string {
  return found.length === 0 ? "0 found" : found.map((place) => place.name).join(", ");
}

function shortened(text: string): string {
  const oneLine = text.replaceAll("\n", " ⏎ ");
  return oneLine.length > MAX_SHOWN_CHARACTERS
    ? `${oneLine.slice(0, MAX_SHOWN_CHARACTERS)}…`
    : oneLine;
}
