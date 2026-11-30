const MIN_VISIBLE_TEXT_LENGTH = 500;
const MAX_MENU_TEXT_LENGTH = 30_000;
const PAGE_TIMEOUT_MILLISECONDS = 10_000;
const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "en,*;q=0.5",
};

export type FetchPage = typeof fetch;

export async function readMenuPage(url: string, fetchPage: FetchPage): Promise<string | null> {
  try {
    const response = await fetchPage(url, {
      headers: BROWSER_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MILLISECONDS),
    });
    if (!response.ok) return null;
    if (!(response.headers.get("content-type") ?? "text/html").includes("html")) return null;
    return menuFromHtml(await response.text());
  } catch (error) {
    console.error("Could not read the menu page", url, error);
    return null;
  }
}

export function menuFromHtml(html: string): string | null {
  const title = pageTitle(html);
  const heading = title ? [`Page title: ${title}`] : [];
  const data = embeddedData(html);
  const dishes = uniqueDishLines(data.flatMap((value) => findDishes(value)));
  if (dishes.length > 0) {
    const currency = data.map((value) => findCurrency(value)).find(Boolean);
    return limit(
      [
        ...heading,
        ...(currency ? [`Currency: ${currency}`] : []),
        "Dishes found in the page data (prices may be in minor units, e.g. cents):",
        ...dishes,
      ].join("\n"),
    );
  }
  const pageText = visibleText(html);
  if (pageText.length < MIN_VISIBLE_TEXT_LENGTH) return null;
  return limit([...heading, "Page text:", pageText].join("\n"));
}

function pageTitle(html: string): string {
  return decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim();
}

function embeddedData(html: string): unknown[] {
  const data: unknown[] = [];
  for (const [, attributes = "", body = ""] of html.matchAll(
    /<script([^>]*)>([\s\S]*?)<\/script>/gi,
  )) {
    if (!/application\/(ld\+)?json|__NEXT_DATA__|__NUXT_DATA__/i.test(attributes)) continue;
    try {
      data.push(JSON.parse(body));
    } catch {
      continue;
    }
  }
  return data;
}

type Dish = { name: string; details: string[] };

function findDishes(value: unknown): Dish[] {
  if (Array.isArray(value)) return value.flatMap((item) => findDishes(item));
  if (typeof value !== "object" || value === null) return [];
  const record = value as Record<string, unknown>;
  const dish = asDish(record);
  if (dish) return [dish];
  if (record.available === false) return [];
  return Object.values(record).flatMap((child) => findDishes(child));
}

function asDish(record: Record<string, unknown>): Dish | undefined {
  const name = text(record.name) ?? text(record.title);
  const offers = record.offers as Record<string, unknown> | undefined;
  const price = scalar(record.price) ?? scalar(offers?.price);
  if (!name || price === undefined || record.available === false) return undefined;
  const weight = scalar(record.weight);
  const allergens = Array.isArray(record.allergens) ? record.allergens.map(String) : [];
  const description = text(record.description);
  return {
    name,
    details: [
      `price: ${price}`,
      ...(weight ? [`weight: ${[weight, text(record.weightType)].filter(Boolean).join(" ")}`] : []),
      ...(allergens.length > 0 ? [`allergens: ${allergens.join(", ")}`] : []),
      ...(description ? [description] : []),
    ],
  };
}

function uniqueDishLines(dishes: Dish[]): string[] {
  const byName = new Map<string, Dish>();
  for (const dish of dishes) {
    const key = dish.name.toLowerCase();
    const known = byName.get(key);
    if (!known || dish.details.join("").length > known.details.join("").length) {
      byName.set(key, dish);
    }
  }
  return [...byName.values()].map((dish) => `- ${[dish.name, ...dish.details].join(" | ")}`);
}

function findCurrency(value: unknown): string | undefined {
  if (Array.isArray(value)) return value.map((item) => findCurrency(item)).find(Boolean);
  if (typeof value !== "object" || value === null) return undefined;
  for (const [key, child] of Object.entries(value)) {
    if (/^(price)?currency$/i.test(key) && typeof child === "string" && /^[A-Z]{3}$/.test(child)) {
      return child;
    }
    const nested = findCurrency(child);
    if (nested) return nested;
  }
  return undefined;
}

function visibleText(html: string): string {
  return decodeEntities(
    html
      .replaceAll(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, " ")
      .replaceAll(/<[^>]+>/g, " "),
  )
    .replaceAll(/\s+/g, " ")
    .trim();
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const collapsed = decodeEntities(value).replaceAll(/\s+/g, " ").trim();
  return collapsed || undefined;
}

function scalar(value: unknown): string | undefined {
  if (typeof value === "number") return String(value);
  return text(value);
}

function decodeEntities(value: string): string {
  return value
    .replaceAll("&nbsp;", " ")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

function limit(menu: string): string {
  return menu.length > MAX_MENU_TEXT_LENGTH ? menu.slice(0, MAX_MENU_TEXT_LENGTH) : menu;
}
