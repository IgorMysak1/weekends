import { InlineKeyboard } from "grammy";
import { messagesFor } from "./messages.js";

export type MenuList = "full" | "suits";

export function summaryKeyboard(sessionId: number, languageCode: string | null): InlineKeyboard {
  const messages = messagesFor(languageCode).menu;
  return new InlineKeyboard()
    .text(messages.fullMenuButton, `menu:full:${sessionId}:1`)
    .text(messages.suitsButton, `menu:suits:${sessionId}:1`);
}

export function pageKeyboard(
  sessionId: number,
  list: MenuList,
  page: number,
  total: number,
  languageCode: string | null,
): InlineKeyboard {
  const messages = messagesFor(languageCode).menu;
  const keyboard = new InlineKeyboard();
  if (page < total) {
    const next =
      list === "full"
        ? messages.nextFullMenuPage(page + 1, total)
        : messages.nextSuitsPage(page + 1, total);
    keyboard.text(next, `menu:${list}:${sessionId}:${page + 1}`).row();
  }
  return list === "full"
    ? keyboard.text(messages.suitsButton, `menu:suits:${sessionId}:1`)
    : keyboard.text(messages.fullMenuButton, `menu:full:${sessionId}:1`);
}
