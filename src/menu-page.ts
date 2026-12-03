import { isRecord } from "./ai-values.js";
export type Dish = { name: string; category?: string; price: string; details: string[] };

export type MenuTab = { name: string; url: string; depth: number };

export type MenuPage = {
  title: string;
  currency?: string;
  dishes: Dish[];
  text: string;
  tabs: MenuTab[];
  currentTab?: string;
  images: string[];
};

const SLUG_KEYS = ["hurl", "slug", "path", "href", "url", "link", "permalink"] as const;
const ASSET_EXTENSION = /\.(pdf|jpe?g|png|gif|webp|svg|ico|css|js|json|xml|zip|mp4|webm)$/i;

export function parseMenuPage(html: string, url: string): MenuPage {
  const data = embeddedData(html);
  const categoryNames = new Map<string, string>();
  for (const value of data) collectNamedIds(value, categoryNames);
  const dishes = data.flatMap((value) => findDishes(value, categoryNames, undefined));
  const dataTabs = findDataTabs(data, url);
  return {
    title: pageTitle(html),
    currency: data.map((value) => findCurrency(value)).find(Boolean),
    dishes: mostDetailed(dishes),
    text: visibleText(html),
    tabs: uniqueTabs([...dataTabs.tabs, ...linkTabs(html, url)], url),
    currentTab: dataTabs.currentTab,
    images: pageImages(html, url),
  };
}

const IMAGE_FILE = /\.(jpe?g|png|webp)$/i;
const NOT_A_MENU_IMAGE = /logo|icon|favicon|avatar|sprite|placeholder|flag|badge|banner|emoji/i;
const MIN_DECLARED_PIXELS = 300;
const SIZE_SUFFIX = /-(\d+x\d+|scaled)(?=\.\w+$)/gi;

function pageImages(html: string, url: string): string[] {
  const page = new URL(url);
  const images = new Map<string, string>();
  const add = (value: string | undefined, preferred: boolean) => {
    const target = value ? safeUrl(decodeEntities(value.trim()), page) : undefined;
    if (!target || !/^https?:$/.test(target.protocol)) return;
    target.hash = "";
    const fileName = target.pathname.split("/").at(-1) ?? "";
    if (!IMAGE_FILE.test(fileName) || NOT_A_MENU_IMAGE.test(fileName)) return;
    const key = `${target.host}${target.pathname.replaceAll(SIZE_SUFFIX, "")}`;
    const known = images.get(key);
    if (!known || (preferred && SIZE_SUFFIX.test(known))) images.set(key, target.href);
    SIZE_SUFFIX.lastIndex = 0;
  };
  for (const [tag = "", name = ""] of html.matchAll(/<(a|img)\b[^>]*>/gi)) {
    const attribute = (key: string) =>
      new RegExp(String.raw`\b${key}\s*=\s*["']([^"']+)["']`, "i").exec(tag)?.[1];
    if (name.toLowerCase() === "a") {
      add(attribute("href"), true);
      continue;
    }
    const declared = [attribute("width"), attribute("height")].map(Number);
    if (declared.some((size) => size > 0 && size < MIN_DECLARED_PIXELS)) continue;
    if (
      NOT_A_MENU_IMAGE.test(attribute("alt") ?? "") ||
      NOT_A_MENU_IMAGE.test(attribute("class") ?? "")
    ) {
      continue;
    }
    add(largestSource(attribute("srcset")) ?? attribute("data-src") ?? attribute("src"), false);
  }
  return [...images.values()];
}

function largestSource(srcset: string | undefined): string | undefined {
  const sources = (srcset ?? "").split(",").flatMap((entry) => {
    const [source, size = ""] = entry.trim().split(/\s+/);
    return source ? [{ source, width: Number.parseInt(size, 10) || 0 }] : [];
  });
  return sources.toSorted((first, second) => second.width - first.width)[0]?.source;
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

function collectNamedIds(value: unknown, names: Map<string, string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectNamedIds(item, names);
    return;
  }
  if (!isRecord(value)) return;
  const id = scalar(value["_id"]) ?? scalar(value.id);
  const name = text(value.name) ?? text(value.title);
  if (id && name && value.price === undefined && !names.has(id)) names.set(id, name);
  for (const child of Object.values(value)) collectNamedIds(child, names);
}

function findDishes(
  value: unknown,
  categoryNames: Map<string, string>,
  context: string | undefined,
): Dish[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => findDishes(item, categoryNames, context));
  }
  if (!isRecord(value) || value.available === false) return [];
  const dish = asDish(value, categoryNames, context);
  if (dish) return [dish];
  const childContext = text(value.name) ?? text(value.title) ?? context;
  return Object.values(value).flatMap((child) => findDishes(child, categoryNames, childContext));
}

function asDish(
  record: Record<string, unknown>,
  categoryNames: Map<string, string>,
  context: string | undefined,
): Dish | undefined {
  const name = text(record.name) ?? text(record.title);
  const offers = isRecord(record.offers) ? record.offers : undefined;
  const price = scalar(record.price) ?? scalar(offers?.price);
  if (!name || price === undefined) return undefined;
  const weight = scalar(record.weight);
  const allergens = Array.isArray(record.allergens) ? record.allergens.map(String) : [];
  const description = text(record.description);
  const category = categoryOf(record.category, categoryNames) ?? context;
  return {
    name,
    ...(category ? { category } : {}),
    price,
    details: [
      ...(weight ? [`weight: ${[weight, text(record.weightType)].filter(Boolean).join(" ")}`] : []),
      ...(allergens.length > 0 ? [`allergens: ${allergens.join(", ")}`] : []),
      ...(description ? [description] : []),
    ],
  };
}

function categoryOf(value: unknown, categoryNames: Map<string, string>): string | undefined {
  if (isRecord(value)) return text(value.name) ?? text(value.title);
  const key = scalar(value);
  return key ? categoryNames.get(key) : undefined;
}

function mostDetailed(dishes: Dish[]): Dish[] {
  const byName = new Map<string, Dish>();
  for (const dish of dishes) {
    const key = dish.name.toLowerCase();
    const known = byName.get(key);
    if (!known || detailLength(dish) > detailLength(known)) byName.set(key, dish);
  }
  return [...byName.values()];
}

function detailLength(dish: Dish): number {
  return dish.details.join("").length;
}

type TabEntry = { name: string; slug: string };

function findDataTabs(data: unknown[], url: string): { tabs: MenuTab[]; currentTab?: string } {
  const page = new URL(url);
  const segments = pathSegments(page.pathname);
  const tabs: MenuTab[] = [];
  let current: { name: string; depth: number } | undefined;
  for (const entries of data.flatMap((value) => tabLists(value))) {
    const index = segments.findIndex((segment) => entries.some((entry) => entry.slug === segment));
    const currentEntry =
      index === -1 ? undefined : entries.find((entry) => entry.slug === segments[index]);
    const listTabs = entries
      .filter((entry) => entry !== currentEntry)
      .map((entry) =>
        index === -1
          ? absoluteTab(entry, page)
          : siblingTab(entry, page, segments.slice(0, index), index + 1),
      )
      .filter((tab) => tab !== undefined);
    if (listTabs.length === 0) continue;
    tabs.push(...listTabs);
    if (currentEntry && (!current || index + 1 < current.depth)) {
      current = { name: currentEntry.name, depth: index + 1 };
    }
  }
  return { tabs, currentTab: current?.name };
}

function tabLists(value: unknown): TabEntry[][] {
  if (Array.isArray(value)) {
    const entries = value.map((item) => tabEntry(item)).filter((entry) => entry !== undefined);
    const nested = value.flatMap((item) => tabLists(item));
    return entries.length >= 2 ? [entries, ...nested] : nested;
  }
  if (!isRecord(value)) return [];
  return Object.values(value).flatMap((child) => tabLists(child));
}

function tabEntry(value: unknown): TabEntry | undefined {
  if (!isRecord(value) || value.price !== undefined || value.offers !== undefined) return undefined;
  if (value.address !== undefined || value.telephone !== undefined) return undefined;
  const name = text(value.name) ?? text(value.title);
  const slug = SLUG_KEYS.map((key) => text(value[key])).find(Boolean);
  return name && slug ? { name, slug } : undefined;
}

function siblingTab(
  entry: TabEntry,
  page: URL,
  parentSegments: string[],
  depth: number,
): MenuTab | undefined {
  if (entry.slug.includes("/")) return absoluteTab(entry, page);
  const path = `/${[...parentSegments, entry.slug].map((segment) => encodeURI(segment)).join("/")}`;
  return sameSiteTab(entry.name, new URL(path, page.origin), page, depth);
}

function absoluteTab(entry: TabEntry, page: URL): MenuTab | undefined {
  if (!/^(https?:\/\/|\/)/i.test(entry.slug)) return undefined;
  const target = safeUrl(entry.slug, page);
  if (!target) return undefined;
  return sameSiteTab(entry.name, target, page, pathSegments(target.pathname).length);
}

function linkTabs(html: string, url: string): MenuTab[] {
  const page = new URL(url);
  const parent = page.pathname.replace(/\/[^/]*\/?$/, "/");
  const tabs: MenuTab[] = [];
  for (const [, href = "", inner = ""] of html.matchAll(
    /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const target = safeUrl(decodeEntities(href), page);
    const name = text(inner.replaceAll(/<[^>]+>/g, " "));
    if (!target || !name) continue;
    const isSibling = target.pathname.startsWith(parent) && parent !== "/";
    const isChild = target.pathname.startsWith(`${page.pathname.replace(/\/$/, "")}/`);
    if (!isSibling && !isChild) continue;
    const tab = sameSiteTab(name, target, page, pathSegments(target.pathname).length);
    if (tab) tabs.push(tab);
  }
  return tabs;
}

function sameSiteTab(name: string, target: URL, page: URL, depth: number): MenuTab | undefined {
  if (target.host !== page.host || ASSET_EXTENSION.test(target.pathname)) return undefined;
  if (isAncestorPath(target.pathname, page.pathname)) return undefined;
  if (!sharesTopSegment(target.pathname, page.pathname)) return undefined;
  target.hash = "";
  return { name, url: target.href, depth };
}

function isAncestorPath(candidate: string, pathname: string): boolean {
  const ancestor = candidate.endsWith("/") ? candidate : `${candidate}/`;
  return pathname !== candidate && pathname.startsWith(ancestor);
}

function sharesTopSegment(candidate: string, pathname: string): boolean {
  const [pageTop, ...pageRest] = pathSegments(pathname);
  if (pageRest.length === 0) return true;
  return pathSegments(candidate)[0] === pageTop;
}

function uniqueTabs(tabs: MenuTab[], url: string): MenuTab[] {
  const seen = new Set([withoutHash(url)]);
  const unique: MenuTab[] = [];
  for (const tab of tabs.toSorted((first, second) => first.depth - second.depth)) {
    if (seen.has(tab.url)) continue;
    seen.add(tab.url);
    unique.push(tab);
  }
  return unique;
}

function withoutHash(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href;
}

function pathSegments(pathname: string): string[] {
  return pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => safeDecode(segment));
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function safeUrl(value: string, base: URL): URL | undefined {
  try {
    return new URL(value, base);
  } catch {
    return undefined;
  }
}

function findCurrency(value: unknown): string | undefined {
  if (Array.isArray(value)) return value.map((item) => findCurrency(item)).find(Boolean);
  if (!isRecord(value)) return undefined;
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
