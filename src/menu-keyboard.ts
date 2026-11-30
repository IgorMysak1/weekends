import { InlineKeyboard } from "grammy";
import type { MenuView } from "./menu.js";
import { messagesFor } from "./messages.js";

const OTHER_VIEW: Record<MenuView, MenuView> = {
  fullMenu: "recommendation",
  recommendation: "fullMenu",
};

export function summaryKeyboard(sessionId: number, languageCode: string | null): InlineKeyboard {
  const { views } = messagesFor(languageCode).menu;
  return new InlineKeyboard()
    .text(views.fullMenu.button, menuPageData(sessionId, "fullMenu", 1))
    .text(views.recommendation.button, menuPageData(sessionId, "recommendation", 1));
}

export function pageKeyboard(
  sessionId: number,
  view: MenuView,
  page: number,
  total: number,
  languageCode: string | null,
): InlineKeyboard {
  const { views } = messagesFor(languageCode).menu;
  const keyboard = new InlineKeyboard();
  if (page < total) {
    keyboard
      .text(views[view].nextPage(page + 1, total), menuPageData(sessionId, view, page + 1))
      .row();
  }
  const other = OTHER_VIEW[view];
  return keyboard.text(views[other].button, menuPageData(sessionId, other, 1));
}

export const MENU_PAGE_DATA = /^menu:(fullMenu|recommendation):(\d+):(\d+)$/;

function menuPageData(sessionId: number, view: MenuView, page: number): string {
  return `menu:${view}:${sessionId}:${page}`;
}
