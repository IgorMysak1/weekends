import { escapeHtml } from "./html.js";
import { categoriesOf, itemsOf, type Menu, type ShownMenuPart } from "./menu.js";
import { messagesFor } from "./messages.js";

const HIGHLIGHTS_PER_CATEGORY = 3;
const MAX_OVERVIEW_LENGTH = 3800;

export function menuOverview(
  menu: Menu,
  part: ShownMenuPart,
  languageCode: string | null,
  { withHeader }: { withHeader: boolean },
): string {
  const messages = messagesFor(languageCode).menu;
  const items = itemsOf(menu, part);
  const header = withHeader ? [placeLine(menu, languageCode)] : [];
  const missing =
    withHeader && menu.missing.length > 0
      ? [messages.couldNotRead(escapeHtml(menu.missing.join(", ")))]
      : [];
  const title = `<b>${messages.parts[part]}</b> · ${messages.itemCount(items.length)}`;
  const body =
    items.length === 0 ? messages.nothingInPart : categoryQuote(items, HIGHLIGHTS_PER_CATEGORY);
  const message = (quote: string) =>
    [...header, ...missing, [title, quote].join("\n"), messages.overviewHint].join("\n\n");

  for (let highlights = HIGHLIGHTS_PER_CATEGORY; highlights >= 0; highlights--) {
    const text = message(items.length === 0 ? body : categoryQuote(items, highlights));
    if (text.length <= MAX_OVERVIEW_LENGTH) return text;
  }
  return message(categoryQuote(items, 0)).slice(0, MAX_OVERVIEW_LENGTH);
}

function placeLine(menu: Menu, languageCode: string | null): string {
  const messages = messagesFor(languageCode).menu;
  const { name, kind, cuisine } = menu.place;
  const about = [kind, cuisine].filter(Boolean).join(" · ");
  if (!name) return [messages.youAreAtUnknown, about].filter(Boolean).join(": ");
  return `${messages.youAreAt} <b>${escapeHtml(name)}</b>${about ? `\n${escapeHtml(about)}` : ""}`;
}

function categoryQuote(items: ReturnType<typeof itemsOf>, highlights: number): string {
  const lines = categoriesOf(items).map((category) => {
    const shown = category.items
      .slice(0, highlights)
      .map((item) => escapeHtml(item.price ? `${item.name} (${item.price})` : item.name));
    const more = category.items.length > highlights && highlights > 0 ? ", …" : "";
    const list = shown.length > 0 ? `: ${shown.join(", ")}${more}` : "";
    return `<b>${escapeHtml(category.name)}</b> (${category.items.length})${list}`;
  });
  return `<blockquote expandable>${lines.join("\n")}</blockquote>`;
}
