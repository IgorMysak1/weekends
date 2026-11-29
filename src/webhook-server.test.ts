import type { AddressInfo } from "node:net";
import { Bot } from "grammy";
import type { BotFullInfo } from "grammy/types";
import { afterEach, describe, expect, it } from "vitest";
import { createWebhookServer, WEBHOOK_PATH } from "./webhook-server.js";

const SECRET = "s3cret_value";

const update = {
  update_id: 1,
  message: {
    message_id: 1,
    date: 0,
    chat: { id: 7, type: "private" },
    from: { id: 7, is_bot: false, first_name: "Ann" },
    text: "hi",
  },
};

let closeServer: (() => void) | undefined;
afterEach(() => closeServer?.());

async function startServer() {
  const handled: unknown[] = [];
  const bot = new Bot("test-token", {
    botInfo: { id: 1, is_bot: true, first_name: "t" } as BotFullInfo,
  });
  bot.on("message", (context) => void handled.push(context.update.update_id));
  const server = createWebhookServer(bot, SECRET);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  closeServer = () => server.close();
  const { port } = server.address() as AddressInfo;
  const request = (path: string, init?: RequestInit) =>
    fetch(`http://localhost:${port}${path}`, init);
  return { handled, request };
}

function postUpdate(headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(update),
  };
}

describe("webhook server", () => {
  it("rejects an update without the secret token and does not handle it", async () => {
    const { handled, request } = await startServer();

    const response = await request(WEBHOOK_PATH, postUpdate());

    expect(response.status).toBe(401);
    expect(handled).toEqual([]);
  });

  it("rejects an update with a wrong secret token and does not handle it", async () => {
    const { handled, request } = await startServer();

    const response = await request(
      WEBHOOK_PATH,
      postUpdate({ "X-Telegram-Bot-Api-Secret-Token": "nope" }),
    );

    expect(response.status).toBe(401);
    expect(handled).toEqual([]);
  });

  it("handles an update carrying the correct secret token", async () => {
    const { handled, request } = await startServer();

    const response = await request(
      WEBHOOK_PATH,
      postUpdate({ "X-Telegram-Bot-Api-Secret-Token": SECRET }),
    );

    expect(response.status).toBe(200);
    expect(handled).toEqual([1]);
  });

  it("answers the health check", async () => {
    const { request } = await startServer();

    const response = await request("/health");

    expect(response.status).toBe(200);
  });

  it("returns 404 for unknown paths", async () => {
    const { request } = await startServer();

    const response = await request(
      "/nope",
      postUpdate({ "X-Telegram-Bot-Api-Secret-Token": SECRET }),
    );

    expect(response.status).toBe(404);
  });
});
