import { drinksAlcohol, type FoodProfile } from "./food-profile.js";
import { escapeHtml, link } from "./html.js";
import { hasAllergens, itemsOf, type Menu, type MenuItem } from "./menu.js";
import { messagesFor } from "./messages.js";

export function menuSummary(
  menu: Menu,
  profile: FoodProfile,
  languageCode: string | null,
  {
    sourceUrl,
    placeShown = false,
    fromMapsPhotos = false,
  }: { sourceUrl?: string | null; placeShown?: boolean; fromMapsPhotos?: boolean } = {},
): string {
  const messages = messagesFor(languageCode).menu;
  const food = itemsOf(menu, "food");
  const drinks = itemsOf(menu, "drinks");
  const sweets = itemsOf(menu, "sweets");
  const withSuits = (line: string, items: MenuItem[]) => {
    const suiting = items.filter((item) => item.suits).length;
    return `• ${line}${suiting > 0 ? ` (${messages.suitYou(suiting)})` : ""}`;
  };
  const alcoholic = drinks.filter((item) => item.alcoholic);
  const nonAlcoholic = drinks.filter((item) => !item.alcoholic);
  const drinksLine = () => {
    if (!drinksAlcohol(profile)) {
      return nonAlcoholic.length > 0
        ? [withSuits(messages.nonAlcoholicDrinks(nonAlcoholic.length), nonAlcoholic)]
        : [];
    }
    if (drinks.length === 0) return [];
    const counts =
      alcoholic.length > 0 && nonAlcoholic.length > 0
        ? messages.drinksSplit(nonAlcoholic.length, alcoholic.length)
        : messages.drinks(drinks.length);
    return [withSuits(counts, drinks)];
  };
  const contents = [
    ...(food.length > 0 ? [withSuits(messages.dishes(food.length), food)] : []),
    ...drinksLine(),
    ...(sweets.length > 0 ? [withSuits(messages.desserts(sweets.length), sweets)] : []),
  ];
  const range = priceRange(food);
  const risky = menu.items.filter(hasAllergens);
  const allergens = [...new Set(risky.flatMap((item) => item.allergens ?? []))];
  return [
    placeShown ? undefined : placeLine(menu, messages.placeUnknown),
    ...(menu.missing.length > 0
      ? [messages.couldNotRead(escapeHtml(menu.missing.join(", ")))]
      : []),
    [
      ...(contents.length > 0 ? [messages.inTheMenu, ...contents] : []),
      ...(range ? [escapeHtml(messages.priceRange(range))] : []),
      ...(risky.length > 0 && !placeShown
        ? [escapeHtml(messages.allergenWarning(risky.length, allergens.join(", ")))]
        : []),
    ].join("\n"),
    messages.summaryHint,
    sourceUrl ? messages.freshFrom(link(sourceUrl)) : undefined,
    fromMapsPhotos ? messages.fromMapsPhotos : undefined,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function placeLine(menu: Menu, placeUnknown: string): string {
  const { name, kind, cuisine } = menu.place;
  const kindText = kind ? capitalized(kind) : undefined;
  if (name) {
    return `📍 ${kindText ? `${escapeHtml(kindText)}: ` : ""}<b>${escapeHtml(name)}</b>${cuisine ? ` · ${escapeHtml(cuisine)}` : ""}`;
  }
  const about = [kindText, cuisine].filter(Boolean).join(" · ");
  return about ? `📍 ${escapeHtml(about)}` : placeUnknown;
}

function priceRange(items: MenuItem[]): string | undefined {
  const prices = items.flatMap((item) => {
    if (!item.price || item.price.trim().startsWith("+")) return [];
    const match = /\d[\d\s]*(?:[.,]\d+)?/.exec(item.price);
    if (!match) return [];
    const amount = Number(match[0].replaceAll(/\s/g, "").replace(",", "."));
    const before = item.price.slice(0, match.index);
    const after = item.price.slice(match.index + match[0].length).split(/[/\d]/)[0] ?? "";
    const currency = (before.trim() ? before : after).replaceAll(/[\s,.-]+/g, " ").trim();
    return Number.isFinite(amount) ? [{ amount, currency }] : [];
  });
  if (prices.length === 0) return undefined;
  const amounts = prices.map((price) => price.amount);
  const lowest = Math.min(...amounts);
  const highest = Math.max(...amounts);
  const currency = mostCommon(prices.map((price) => price.currency).filter(Boolean));
  const range = lowest === highest ? `${lowest}` : `${lowest}–${highest}`;
  return currency ? `${range} ${currency}` : range;
}

function mostCommon(values: string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].toSorted((first, second) => second[1] - first[1])[0]?.[0];
}

function capitalized(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}
