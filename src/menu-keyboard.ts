import { InlineKeyboard } from "grammy";
import { type Menu, partsWithItems, type ShownMenuPart } from "./menu.js";
import { messagesFor } from "./messages.js";

export function menuKeyboard(
  sessionId: number,
  menu: Menu,
  shownPart: ShownMenuPart,
  languageCode: string | null,
): InlineKeyboard {
  const messages = messagesFor(languageCode).menu;
  const parts = partsWithItems(menu);
  const keyboard = new InlineKeyboard();
  for (const part of parts) {
    keyboard.text(messages.recommendButtons[part], `menu:recommend:${sessionId}:${part}`).row();
  }
  for (const part of parts.filter((candidate) => candidate !== shownPart)) {
    keyboard.text(messages.showButtons[part], `menu:show:${sessionId}:${part}`);
  }
  return keyboard;
}
