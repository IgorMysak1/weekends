import { capped } from "./ai-values.js";
import { drinksAlcohol, type FoodProfile, hasAllergies } from "./food-profile.js";
import { escapeHtml } from "./html.js";
import {
  categoriesOf,
  hasAllergens,
  hasAvoidedFoods,
  itemsOf,
  MENU_PARTS,
  type Menu,
  type MenuItem,
  type MenuPart,
  SHOWN_MENU_PARTS,
} from "./menu.js";
import { messagesFor } from "./messages.js";

const MAX_PAGE_LENGTH = 3800;
const TITLE_ALLOWANCE = 80;
const BLOCK_SEPARATOR = "\n\n";
const MAX_DETAILS_LENGTH = 400;

type Messages = ReturnType<typeof messagesFor>["menu"];
type ItemNote = { icon: string; text: string };

export function fullMenuPages(
  menu: Menu,
  profile: FoodProfile,
  languageCode: string | null,
): string[] {
  const messages = messagesFor(languageCode).menu;
  const blocks = MENU_PARTS.flatMap((part) =>
    categoriesOf(itemsOf(menu, part)).map((category, index) => {
      const items = category.items.map((item) => itemText(item, messages));
      const categoryText = `<b><u>${escapeHtml(category.name)}</u></b>\n${items.join(BLOCK_SEPARATOR)}`;
      return index === 0
        ? `${partHeader(part, messages)}${BLOCK_SEPARATOR}${categoryText}`
        : categoryText;
    }),
  );
  return paginate(blocks, messages.views.fullMenu.title, staffNote(profile, messages));
}

export function recommendationPages(
  menu: Menu,
  profile: FoodProfile,
  languageCode: string | null,
): string[] {
  const messages = messagesFor(languageCode).menu;
  const allowed = (item: MenuItem) =>
    !hasAllergens(item) &&
    (drinksAlcohol(profile) || !item.alcoholic) &&
    (!hasAvoidedFoods(item) || (item.greatToTry && profile.adventurousness === "surprise_me"));
  const section = (header: string, items: MenuItem[]) =>
    [header, ...items.map((item) => itemText(item, messages))].join(BLOCK_SEPARATOR);
  const blocks = [
    ...SHOWN_MENU_PARTS.flatMap((part) => {
      const items = itemsOf(menu, part).filter((item) => item.suits && allowed(item));
      return items.length > 0 ? [section(partHeader(part, messages), items)] : [];
    }),
    ...(menu.items.some((item) => item.greatToTry && allowed(item))
      ? [
          section(
            `<b>${messages.greatToTry.toLocaleUpperCase()}</b>`,
            menu.items.filter((item) => item.greatToTry && allowed(item)),
          ),
        ]
      : []),
  ];
  if (blocks.length === 0) return [messages.nothingSuits];
  return paginate(blocks, messages.views.recommendation.title, staffNote(profile, messages));
}

export function itemText(
  item: MenuItem,
  messages: Messages,
  note: ItemNote | null = itemNote(item, messages) ?? null,
): string {
  const about = item.description ?? (item.details && capped(item.details, MAX_DETAILS_LENGTH));
  const quoted = [
    ...(about ? [escapeHtml(about)] : []),
    ...(hasAllergens(item)
      ? [`⚠️ ${messages.mayContain}: ${escapeHtml(item.allergens?.join(", ") ?? "")}`]
      : []),
    ...(hasAvoidedFoods(item)
      ? [`🚫 ${messages.hasAvoidedFood}: ${escapeHtml(item.avoided?.join(", ") ?? "")}`]
      : []),
    ...(note ? [`${note.icon} ${escapeHtml(note.text)}`] : []),
  ];
  const title = `<b>${escapeHtml(item.name)}</b>${item.price ? ` · ${escapeHtml(item.price)}` : ""}`;
  return quoted.length > 0 ? `${title}\n<blockquote>${quoted.join("\n")}</blockquote>` : title;
}

function partHeader(part: MenuPart, messages: Messages): string {
  return `<b>${messages.parts[part].toLocaleUpperCase()}</b>`;
}

function staffNote(profile: FoodProfile, messages: Messages): string {
  return hasAllergies(profile) ? messages.confirmWithStaff : "";
}

function itemNote(item: MenuItem, messages: Messages): ItemNote | undefined {
  if (item.special) return { icon: "⭐", text: item.note ?? messages.notes.special };
  if (item.suits) return { icon: "👍", text: item.note ?? messages.notes.suits };
  if (item.greatToTry) return { icon: "🎲", text: item.note ?? messages.notes.greatToTry };
  return undefined;
}

function paginate(blocks: string[], title: string, footer: string): string[] {
  const budget = MAX_PAGE_LENGTH - TITLE_ALLOWANCE - footer.length;
  const pieces = blocks.flatMap((block) =>
    block.length <= budget ? [block] : split(block, budget),
  );
  const pages: string[][] = [];
  let page: string[] = [];
  let length = 0;
  for (const piece of pieces) {
    if (page.length > 0 && length + piece.length + BLOCK_SEPARATOR.length > budget) {
      pages.push(page);
      page = [];
      length = 0;
    }
    page.push(piece);
    length += piece.length + BLOCK_SEPARATOR.length;
  }
  if (page.length > 0) pages.push(page);
  return pages.map((content, index) =>
    [
      pages.length > 1 ? `${title} · ${index + 1}/${pages.length}` : title,
      ...content,
      ...(index === pages.length - 1 && footer ? [footer] : []),
    ].join(BLOCK_SEPARATOR),
  );
}

function split(block: string, budget: number): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const paragraph of block.split(BLOCK_SEPARATOR)) {
    const joined = current ? `${current}${BLOCK_SEPARATOR}${paragraph}` : paragraph;
    if (current && joined.length > budget) {
      pieces.push(current);
      current = paragraph;
    } else {
      current = joined;
    }
  }
  return current ? [...pieces, current] : pieces;
}
