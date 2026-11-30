import type { AiContent, AiProvider, AiTool } from "./ai-provider.js";
import type { MenuSession } from "./database/schema.js";
import { MENU_PARTS, type Menu, type MenuItem, type MenuPart, type Place } from "./menu.js";
import type { SiteDish, SiteMenu } from "./menu-site.js";
import { languageName } from "./onboarding-prompt.js";

export type DownloadFile = (fileId: string) => Promise<Uint8Array>;
export type ReadSite = (url: string) => Promise<SiteMenu | null>;

const SAMPLE_DISHES_PER_CATEGORY = 3;

const placeSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: {
      type: "string",
      description:
        "The restaurant's own name only, if the menu shows it: no page title, tab or section name.",
    },
    kind: {
      type: "string",
      description:
        "What kind of place it is (restaurant, café, bar, bakery…), in the User's language.",
    },
    cuisine: {
      type: "string",
      description:
        "Its kind of food in a few words (e.g. Middle Eastern street food), in the User's language.",
    },
  },
};

const partSchema = {
  type: "string",
  enum: MENU_PARTS,
  description:
    "food: savoury dishes and breakfasts; drinks: anything to drink, alcohol included; sweets: desserts, cakes, pastries, ice cream; other: not food or drink (vouchers, merchandise, pet menu).",
};

export const DESCRIBE_MENU_TOOL: AiTool = {
  name: "describe_menu",
  description: "Describe the place and sort each menu category into a part of the menu.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      place: placeSchema,
      priceDivisor: {
        type: "integer",
        enum: [1, 100],
        description:
          "100 when the prices are in minor units (cents, grosze), e.g. 4500 for a salad that costs 45.00; otherwise 1.",
      },
      currencyLabel: {
        type: "string",
        description: "How prices are labelled locally, e.g. zł, €, CZK.",
      },
      categories: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            name: {
              type: "string",
              description:
                "The category's name in the User's language, short and clear on its own (e.g. a build-your-own step: \"Sandwich, step 2: bread\").",
            },
            part: partSchema,
          },
          required: ["id", "name", "part"],
        },
      },
    },
    required: ["place", "priceDivisor", "categories"],
  },
};

export const READ_MENU_TOOL: AiTool = {
  name: "read_menu",
  description: "Save every item on the menu, grouped by its categories.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      place: placeSchema,
      categories: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: {
              type: "string",
              description:
                "The category's name in the User's language, short and clear on its own (e.g. a build-your-own step: \"Sandwich, step 2: bread\").",
            },
            part: partSchema,
            items: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  name: { type: "string", description: "As written on the menu." },
                  price: {
                    type: "string",
                    description: "As shown, with the currency, e.g. 190 CZK.",
                  },
                  details: {
                    type: "string",
                    description:
                      "Ingredients, description, size or weight, in the User's language. Leave out if there are none.",
                  },
                },
                required: ["name"],
              },
            },
          },
          required: ["name", "part", "items"],
        },
      },
    },
    required: ["place", "categories"],
  },
};

export const MENU_UNREADABLE_TOOL: AiTool = {
  name: "menu_unreadable",
  description:
    "Call this instead when you can't read the menu: the link can't be opened, the page has no menu on it, or the photo is unreadable.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: { reason: { type: "string", description: "A few words on what went wrong." } },
  },
};

export async function readMenu({
  ai,
  session,
  languageCode,
  downloadFile,
  readSite,
}: {
  ai: AiProvider;
  session: MenuSession;
  languageCode: string | null;
  downloadFile: DownloadFile;
  readSite: ReadSite;
}): Promise<Menu | undefined> {
  if (session.source === "url") {
    if (!session.url) throw new Error(`Menu Session ${session.id} has no URL`);
    const site = await readSite(session.url);
    if (site && site.dishes.length > 0) return describeSiteMenu(ai, site, languageCode);
    const content: AiContent[] = site
      ? [
          { type: "text", text: `Here's the text of the menu pages from ${session.url}:` },
          ...site.texts.map((page) => ({
            type: "text" as const,
            text: `## ${page.name}\n${page.text}`,
          })),
        ]
      : [
          { type: "text", text: "Here's the menu link:" },
          { type: "url", url: session.url },
        ];
    return extractMenu(ai, content, site?.missing ?? [], languageCode);
  }
  const photos = await Promise.all(session.fileIds.map((fileId) => downloadFile(fileId)));
  return extractMenu(
    ai,
    [
      {
        type: "text",
        text: photos.length > 1 ? "Here's the menu, in several photos:" : "Here's the menu:",
      },
      ...photos.map((photo) => ({
        type: "image" as const,
        mediaType: "image/jpeg" as const,
        data: Buffer.from(photo).toString("base64"),
      })),
    ],
    [],
    languageCode,
  );
}

type SiteCategory = { id: string; name: string; dishes: SiteDish[] };

async function describeSiteMenu(
  ai: AiProvider,
  site: SiteMenu,
  languageCode: string | null,
): Promise<Menu | undefined> {
  const categories = siteCategories(site.dishes);
  const response = await ai.respond({
    system: readingSystemPrompt(languageCode),
    messages: [
      {
        role: "user",
        content: [
          "The menu was read from a restaurant's website. Describe the place and sort every category into a part of the menu by calling describe_menu.",
          "",
          `Page title: ${site.title}`,
          ...(site.currency ? [`Currency code: ${site.currency}`] : []),
          "Categories (id | tab › category | number of items | a few items with their raw prices):",
          ...categories.map(
            (category) =>
              `${category.id} | ${category.name} | ${category.dishes.length} | ${category.dishes
                .slice(0, SAMPLE_DISHES_PER_CATEGORY)
                .map((dish) => `${dish.name} (${dish.price})`)
                .join("; ")}`,
          ),
        ].join("\n"),
      },
    ],
    tools: [DESCRIBE_MENU_TOOL],
  });
  const input = toolInput(response.toolCalls, DESCRIBE_MENU_TOOL.name);
  if (!input) return undefined;
  const divisor = input.priceDivisor === 100 ? 100 : 1;
  const currency = text(input.currencyLabel) ?? site.currency ?? "";
  const parts = new Map<string, MenuPart>();
  const names = new Map<string, string>();
  if (Array.isArray(input.categories)) {
    for (const entry of input.categories) {
      if (!isRecord(entry)) continue;
      const id = text(entry.id);
      const part = asPart(entry.part);
      const name = text(entry.name);
      if (id && part) parts.set(id, part);
      if (id && name) names.set(id, name);
    }
  }
  return {
    place: asPlace(input.place),
    items: categories.flatMap((category) =>
      category.dishes.map((dish) => ({
        name: dish.name,
        price: formatPrice(dish.price, divisor, currency),
        ...(dish.details.length > 0 ? { details: dish.details.join(" · ") } : {}),
        category: names.get(category.id) ?? dish.category ?? dish.tab ?? site.title,
        part: parts.get(category.id) ?? "food",
      })),
    ),
    missing: site.missing,
  };
}

function siteCategories(dishes: SiteDish[]): SiteCategory[] {
  const categories = new Map<string, SiteCategory>();
  for (const dish of dishes) {
    const name = [dish.tab, dish.category].filter(Boolean).join(" › ") || "Menu";
    const category = categories.get(name) ?? { id: `c${categories.size + 1}`, name, dishes: [] };
    category.dishes.push(dish);
    categories.set(name, category);
  }
  return [...categories.values()];
}

async function extractMenu(
  ai: AiProvider,
  content: AiContent[],
  missing: string[],
  languageCode: string | null,
): Promise<Menu | undefined> {
  const response = await ai.respond({
    system: readingSystemPrompt(languageCode),
    messages: [
      {
        role: "user",
        content: [
          ...content,
          {
            type: "text",
            text: "Save every item on this menu with read_menu, or call menu_unreadable if you can't read it.",
          },
        ],
      },
    ],
    tools: [READ_MENU_TOOL, MENU_UNREADABLE_TOOL],
  });
  const input = toolInput(response.toolCalls, READ_MENU_TOOL.name);
  if (!input || !Array.isArray(input.categories)) return undefined;
  const items = input.categories.flatMap((entry): MenuItem[] => {
    if (!isRecord(entry) || !Array.isArray(entry.items)) return [];
    const category = text(entry.name) ?? "Menu";
    const part = asPart(entry.part) ?? "food";
    return entry.items.flatMap((item): MenuItem[] => {
      if (!isRecord(item)) return [];
      const name = text(item.name);
      if (!name) return [];
      const price = text(item.price);
      const details = text(item.details);
      return [
        { name, ...(price ? { price } : {}), ...(details ? { details } : {}), category, part },
      ];
    });
  });
  if (items.length === 0) return undefined;
  return { place: asPlace(input.place), items, missing };
}

function readingSystemPrompt(languageCode: string | null): string {
  const language = languageName(languageCode);
  return [
    "You read restaurant menus for Weekends, a Telegram bot that helps people decide what to order.",
    "Always answer by calling one of the tools you are given, never with plain text.",
    `Keep item names and prices exactly as the menu writes them. Write everything else (the place's kind and cuisine, category names, item details) in ${language}.`,
    "Skip entries that aren't items, like a heading repeated as an item.",
    "Include every item: don't skip, merge or summarise items.",
  ].join("\n");
}

function formatPrice(raw: string, divisor: number, currency: string): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return [raw, currency].filter(Boolean).join(" ");
  const amount = value / divisor;
  const shown = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return [shown, currency].filter(Boolean).join(" ");
}

function toolInput(
  toolCalls: { name: string; input: unknown }[],
  name: string,
): Record<string, unknown> | undefined {
  const input = toolCalls.find((call) => call.name === name)?.input;
  return isRecord(input) ? input : undefined;
}

function asPlace(value: unknown): Place {
  if (!isRecord(value)) return {};
  const name = text(value.name);
  const kind = text(value.kind);
  const cuisine = text(value.cuisine);
  return { ...(name ? { name } : {}), ...(kind ? { kind } : {}), ...(cuisine ? { cuisine } : {}) };
}

function asPart(value: unknown): MenuPart | undefined {
  return MENU_PARTS.find((part) => part === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
