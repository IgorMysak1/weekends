import { readableImage } from "./image-editing.js";
import { isPdf } from "./public-fetch.js";
import { type Dish, type MenuPage, type MenuTab, parseMenuPage } from "./menu-page.js";

const MAX_PAGES = 25;
const MAX_TAB_LEVELS = 2;
const CONCURRENT_FETCHES = 6;
const MIN_PAGE_TEXT_LENGTH = 500;
const MAX_PAGE_TEXT_LENGTH = 15_000;
const PAGE_TIMEOUT_MILLISECONDS = 10_000;
const MAX_MENU_IMAGES = 12;
const MAX_IMAGE_BYTES = 15_000_000;
const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "en,*;q=0.5",
};

export type FetchPage = typeof fetch;

type ReadTab = { name?: string; url: string; page: MenuPage };
type MissingTab = { name: string; reason: "unreadable" | "limit" };

export async function readMenuSite(url: string, fetchPage: FetchPage): Promise<SiteMenu | null> {
  const first = await loadPageOrPdf(url, fetchPage);
  if (!first) return null;
  if (first instanceof Uint8Array) {
    return { ...emptySiteMenu([], []), title: url, documents: [first] };
  }
  const read: ReadTab[] = [{ name: first.currentTab, url, page: first }];
  const missing: MissingTab[] = [];
  const visited = new Set([url]);
  let discovered = first.tabs;

  for (let level = 0; level < MAX_TAB_LEVELS && discovered.length > 0; level++) {
    const queue: MenuTab[] = [];
    for (const tab of discovered) {
      if (visited.has(tab.url) || isCovered(tab, read)) continue;
      visited.add(tab.url);
      queue.push(tab);
    }
    const room = Math.max(0, MAX_PAGES - read.length);
    missing.push(...queue.slice(room).map((tab) => ({ name: tab.name, reason: "limit" as const })));
    const toFetch = queue.slice(0, room);
    const pages = await mapConcurrently(toFetch, CONCURRENT_FETCHES, (tab) =>
      loadHtmlPage(tab.url, fetchPage),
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
  const menu = siteMenu(read, missing);
  if (menu) return menu;
  const images = await menuImages(read, fetchPage);
  if (images.length === 0) return null;
  return { ...emptySiteMenu(read, missing), images };
}

async function menuImages(read: ReadTab[], fetchPage: FetchPage): Promise<Uint8Array[]> {
  const urls = [...new Set(read.flatMap(({ page }) => page.images))].slice(0, MAX_MENU_IMAGES);
  const images = await mapConcurrently(urls, CONCURRENT_FETCHES, (url) =>
    loadImage(url, fetchPage),
  );
  return images.filter((image) => image !== undefined);
}

async function loadImage(url: string, fetchPage: FetchPage): Promise<Uint8Array | undefined> {
  try {
    const response = await fetchPage(url, {
      headers: { ...BROWSER_HEADERS, Accept: "image/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MILLISECONDS),
    });
    if (!response.ok || !(response.headers.get("content-type") ?? "").startsWith("image/")) {
      return undefined;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > MAX_IMAGE_BYTES ? undefined : await readableImage(bytes);
  } catch (error) {
    console.error("Could not read a menu image", url, error);
    return undefined;
  }
}

async function loadHtmlPage(url: string, fetchPage: FetchPage): Promise<MenuPage | undefined> {
  const loaded = await loadPageOrPdf(url, fetchPage);
  return loaded instanceof Uint8Array ? undefined : loaded;
}

async function loadPageOrPdf(
  url: string,
  fetchPage: FetchPage,
): Promise<MenuPage | Uint8Array | undefined> {
  try {
    const response = await fetchPage(url, {
      headers: { ...BROWSER_HEADERS, Accept: `${BROWSER_HEADERS.Accept},application/pdf` },
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MILLISECONDS),
    });
    if (!response.ok) return undefined;
    const contentType = response.headers.get("content-type") ?? "text/html";
    if (isPdf(contentType, response.url || url)) {
      return new Uint8Array(await response.arrayBuffer());
    }
    if (!contentType.includes("html")) return undefined;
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

export type SiteDish = Dish & { tab?: string };

export type SiteMenu = {
  title: string;
  currency?: string;
  pricesInMinorUnits: boolean;
  dishes: SiteDish[];
  texts: { name: string; text: string }[];
  images: Uint8Array[];
  documents: Uint8Array[];
  missing: string[];
};

const MINOR_UNIT_PRICE_HOSTS = [/(^|\.)choiceqr\.com$/];

function siteMenu(read: ReadTab[], missing: MissingTab[]): SiteMenu | null {
  const listed = new Set<string>();
  const dishes: SiteDish[] = [];
  for (const tab of read) {
    for (const dish of tab.page.dishes) {
      const key = dish.name.toLowerCase();
      if (listed.has(key)) continue;
      listed.add(key);
      dishes.push({ ...dish, ...(tab.name ? { tab: tab.name } : {}) });
    }
  }
  const texts =
    dishes.length > 0
      ? []
      : read
          .filter(({ page }) => page.text.length >= MIN_PAGE_TEXT_LENGTH)
          .map((tab) => ({
            name: tab.name ?? (tab.page.title || tab.url),
            text: tab.page.text.slice(0, MAX_PAGE_TEXT_LENGTH),
          }));
  if (dishes.length === 0 && texts.length === 0) return null;
  return { ...emptySiteMenu(read, missing), dishes, texts };
}

function emptySiteMenu(read: ReadTab[], missing: MissingTab[]): SiteMenu {
  const [first] = read;
  return {
    title: first?.page.title ?? "",
    currency: read.map(({ page }) => page.currency).find(Boolean),
    pricesInMinorUnits: MINOR_UNIT_PRICE_HOSTS.some((host) =>
      host.test(new URL(first?.url ?? "https://unknown.invalid").hostname),
    ),
    dishes: [],
    texts: [],
    images: [],
    documents: [],
    missing: missing.map((tab) =>
      tab.reason === "unreadable" ? tab.name : `${tab.name} (not opened: too many pages)`,
    ),
  };
}
