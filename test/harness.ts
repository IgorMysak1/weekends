import type { BotFullInfo, Update } from "grammy/types";
import { createBot } from "../src/bot.js";

type ApiCall = { method: string; payload: Record<string, unknown> };

const botInfo = {
  id: 1,
  is_bot: true,
  first_name: "Weekends Test",
  username: "weekends_test_bot",
} as BotFullInfo;

export function createTestBot() {
  const calls: ApiCall[] = [];
  const bot = createBot({ token: "test-token", botInfo });

  bot.api.config.use(async (_previous, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return { ok: true, result: fakeResult(method, payload) } as never;
  });

  let nextUpdateId = 1;
  return {
    calls,
    sendUpdate: (update: Omit<Update, "update_id">) =>
      bot.handleUpdate({ update_id: nextUpdateId++, ...update }),
  };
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

let nextMessageId = 1;
export function textUpdate(text: string, from = { id: 42, first_name: "Ann" }) {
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
