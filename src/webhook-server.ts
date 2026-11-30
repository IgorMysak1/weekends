import { createServer, type Server } from "node:http";
import { type Bot, type Context, webhookCallback } from "grammy";

export const WEBHOOK_PATH = "/telegram/webhook";

export function createWebhookServer<CustomContext extends Context>(
  bot: Bot<CustomContext>,
  secretToken: string,
): Server {
  const handleUpdate = webhookCallback(bot, "http", { secretToken, onTimeout: "return" });
  return createServer((request, response) => {
    if (request.method === "POST" && request.url === WEBHOOK_PATH) {
      return void handleUpdate(request, response);
    }
    if (request.method === "GET" && request.url === "/health") {
      return void response.writeHead(200).end("ok");
    }
    response.writeHead(404).end();
  });
}
