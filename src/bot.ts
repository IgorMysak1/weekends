import { Bot } from "grammy";
import type { BotFullInfo } from "grammy/types";

export type BotDependencies = {
  token: string;
  botInfo?: BotFullInfo;
};

export function createBot({ token, botInfo }: BotDependencies): Bot {
  const bot = new Bot(token, { botInfo });
  bot.on("message:text", (context) => context.reply("hello weekend"));
  return bot;
}
