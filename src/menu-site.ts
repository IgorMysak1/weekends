import { type Dish, type MenuPage, type MenuTab, parseMenuPage } from "./menu-page.js";

const MAX_PAGES = 25;
const MAX_TAB_LEVELS = 2;
const CONCURRENT_FETCHES = 6;
const MIN_PAGE_TEXT_LENGTH = 500;
const MAX_PAGE_TEXT_LENGTH = 15_000;
const MAX_MENU_TEXT_LENGTH = 120_000;
const PAGE_TIMEOUT_MILLISECONDS = 10_000;
const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "en,*;q=0.5",
};

export type FetchPage = typeof fetch;

type ReadTab = { name?: string; url: string; page: MenuPage };
type MissingTab = { name: string; reason: "unreadable" | "limit" };

export async function readMenuSite(url: string, fetchPage: FetchPage): Promise<string | null> {
  const first = await loadPage(url, fetchPage);
  if (!first) return null;
  const read: ReadTab[] = [{ name: first.currentTab, url, page: first }];
  const missing: MissingTab[] = [];
  const visited = new Set([url]);
  let discovered = first.tabs;

  for (let level = 0; level < MAX_TAB_LEVELS && discovered.length > 0; level++) {
    const queue = discovered.filter((tab) => !visited.has(tab.url) && !isCovered(tab, read));
    for (const tab of queue) visited.add(tab.url);
    const room = Math.max(0, MAX_PAGES - read.length);
    missing.push(...queue.slice(room).map((tab) => ({ name: tab.name, reason: "limit" as const })));
    const toFetch = queue.slice(0, room);
    const pages = await mapConcurrently(toFetch, CONCURRENT_FETCHES, (tab) =>
      loadPage(tab.url, fetchPage),
    );
    discovered = [];
    for (const [index, tab] of toFetch.entries()) {
      const page = pages[index];
      if (page) {
        read.push({ name: tab.name, url: tab.url, page });
        discovered.push(...page.tabs);
      } else {
        missing.push({ name: tab.name, reason: "unreadable" });
      }
    }
  }
  return formatMenu(read, missing);
}

async function loadPage(url: string, fetchPage: FetchPage): Promise<MenuPage | undefined> {
  try {
    const response = await fetchPage(url, {
      headers: BROWSER_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MILLISECONDS),
    });
    if (!response.ok) return undefined;
    if (!(response.headers.get("content-type") ?? "text/html").includes("html")) return undefined;
    return parseMenuPage(await response.text(), response.url || url);
  } catch (error) {
    console.error("Could not read a menu page", url, error);
    return undefined;
  }
}

function isCovered(tab: MenuTab, read: ReadTab[]): boolean {
  const tabPath = new URL(tab.url).pathname;
  return read.some(({ url, page }) => {
    const readPath = new URL(url).pathname;
    const isNear =
      parentPath(tabPath) === parentPath(readPath) || tabPath.startsWith(`${readPath}/`);
    return isNear && page.dishes.some((dish) => sameName(dish.category, tab.name));
  });
}

function parentPath(pathname: string): string {
  return pathname.replace(/\/[^/]*\/?$/, "/");
}

function sameName(first: string | undefined, second: string): boolean {
  return first?.trim().toLowerCase() === second.trim().toLowerCase();
}

async function mapConcurrently<Item, Result>(
  items: Item[],
  concurrency: number,
  work: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = Array.from({ length: items.length });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      if (item !== undefined) results[index] = await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

function formatMenu(read: ReadTab[], missing: MissingTab[]): string | null {
  const hasDishes = read.some(({ page }) => page.dishes.length > 0);
  const listed = new Set<string>();
  const blocks: string[] = [];
  for (const tab of read) {
    const lines = hasDishes ? dishLines(tab.page.dishes, listed) : pageTextLines(tab.page);
    if (lines.length === 0) continue;
    blocks.push([`## ${tab.name ?? (tab.page.title || tab.url)}`, ...lines].join("\n"));
  }
  if (blocks.length === 0) return null;

  const [first] = read;
  const currency = read.map(({ page }) => page.currency).find(Boolean);
  const header = [
    ...(first?.page.title ? [`Page title: ${first.page.title}`] : []),
    ...(currency ? [`Currency: ${currency}`] : []),
    ...(hasDishes
      ? ["Prices are copied from the page data and may be in minor units (e.g. 4500 = 45.00)."]
      : []),
    ...(first?.name && blocks.length > 1
      ? [`The User's link opened the "${first.name}" tab. The other tabs below were read too.`]
      : []),
  ];
  const footer = missingLine(missing);
  const menu = [header.join("\n"), ...blocks, ...(footer ? [footer] : [])].join("\n\n");
  if (menu.length <= MAX_MENU_TEXT_LENGTH) return menu;
  return `${menu.slice(0, MAX_MENU_TEXT_LENGTH)}\n\n[The menu was cut off here because it is very long, so some dishes are missing.]`;
}

function dishLines(dishes: Dish[], listed: Set<string>): string[] {
  const groups = new Map<string, string[]>();
  for (const dish of dishes) {
    const key = dish.name.toLowerCase();
    if (listed.has(key)) continue;
    listed.add(key);
    const group = groups.get(dish.category ?? "") ?? [];
    group.push(`- ${[dish.name, ...dish.details].join(" | ")}`);
    groups.set(dish.category ?? "", group);
  }
  return [...groups].flatMap(([category, lines]) => [
    ...(category ? [`### ${category}`] : []),
    ...lines,
  ]);
}

function pageTextLines(page: MenuPage): string[] {
  if (page.text.length < MIN_PAGE_TEXT_LENGTH) return [];
  return [page.text.slice(0, MAX_PAGE_TEXT_LENGTH)];
}

function missingLine(missing: MissingTab[]): string | undefined {
  if (missing.length === 0) return undefined;
  const unreadable = missing.filter((tab) => tab.reason === "unreadable").map((tab) => tab.name);
  const skipped = missing.filter((tab) => tab.reason === "limit").map((tab) => tab.name);
  return [
    ...(unreadable.length > 0
      ? [`Tabs that couldn't be read, so you haven't seen them: ${unreadable.join(", ")}.`]
      : []),
    ...(skipped.length > 0
      ? [`Tabs not opened because the menu has too many pages: ${skipped.join(", ")}.`]
      : []),
  ].join("\n");
}
