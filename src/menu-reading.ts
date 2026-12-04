import type { AiContent, AiProvider, AiTool } from "./ai-provider.js";
import type { MenuSession } from "./database/schema.js";
import { isRecord, list } from "./ai-values.js";
import { imageMediaType } from "./image-type.js";
import { drinksAlcohol, type FoodProfile, profileFingerprint } from "./food-profile.js";
import {
  hasAvoidedFoods,
  type ItemJudgement,
  MENU_PARTS,
  type Menu,
  type MenuItem,
  type MenuPart,
  type Place,
} from "./menu.js";
import type { SiteDish, SiteMenu } from "./menu-site.js";
import { languageName, pureLanguageRule } from "./onboarding-prompt.js";
import { pickingRules, profileText } from "./recommendation-prompt.js";

export type DownloadFile = (fileId: string) => Promise<Uint8Array>;
type ReadSite = (url: string) => Promise<SiteMenu | null>;

const MAX_SITE_DETAILS_LENGTH = 600;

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

const judgementProperties = {
  alcoholic: { type: "boolean", description: "Drinks only: true when it contains alcohol." },
  suits: {
    type: "boolean",
    description: "True when it clearly suits the User. See how to judge items.",
  },
  greatToTry: {
    type: "boolean",
    description: "True for the few items the User might not pick but would probably enjoy.",
  },
  special: {
    type: "boolean",
    description:
      "True only when the menu itself marks it as a chef's tip, house special, signature dish or bestseller.",
  },
  allergens: {
    type: "array",
    items: { type: "string" },
    description:
      "Which of the User's allergies it probably contains, written exactly as in the Food Profile. Leave out when none.",
  },
  avoided: {
    type: "array",
    items: { type: "string" },
    description:
      "Which of the User's avoided foods it probably contains, written exactly as in the Food Profile. Leave out when none.",
  },
};

const foodMatches = (key: string, description: string) => ({
  type: "array",
  description,
  items: {
    type: "object",
    additionalProperties: false,
    properties: {
      id: { type: "string" },
      [key]: {
        type: "array",
        items: { type: "string" },
        description: "Written exactly as in the Food Profile.",
      },
    },
    required: ["id", key],
  },
});

const idList = (description: string) => ({
  type: "array",
  items: { type: "string" },
  description,
});

export const DESCRIBE_MENU_TOOL: AiTool = {
  name: "describe_menu",
  description:
    "Describe the place, sort each menu category into a part of the menu and judge the items for the User.",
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
            alcoholic: {
              type: "boolean",
              description: "True when every drink in it contains alcohol (wine, beer, cocktails).",
            },
          },
          required: ["id", "name", "part"],
        },
      },
      alcoholicItems: idList(
        "Ids of alcoholic drinks in categories that aren't marked alcoholic as a whole.",
      ),
      suits: idList("Ids of the items that clearly suit the User."),
      greatToTry: idList("Ids of the few items the User might not pick but would probably enjoy."),
      special: idList(
        "Ids of the items the menu itself marks as a chef's tip, house special, signature dish or bestseller.",
      ),
      allergens: foodMatches(
        "allergens",
        "Items that probably contain one of the User's allergies.",
      ),
      avoided: foodMatches(
        "avoided",
        "Items that probably contain one of the User's avoided foods.",
      ),
    },
    required: ["place", "priceDivisor", "categories", "suits"],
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
                    description:
                      'The amount, then the currency label, e.g. "240 Kč" or "+10 Kč" for an add-on, even when the menu shows the currency only once. When the menu gives several sizes or portions, keep them all, smallest first, e.g. "80 Kč / 2 pcs 155 Kč" or "130 Kč / bottle 800 Kč".',
                  },
                  details: {
                    type: "string",
                    description:
                      "Ingredients, description, size or weight, as written on the menu, plus what a legend symbol next to it means. Leave out if there are none.",
                  },
                  ...judgementProperties,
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

export type MenuToRead = { source: "url"; url: string } | { source: "photos"; fileIds: string[] };

export function menuToRead(session: MenuSession): MenuToRead {
  if (session.source === "photos") return { source: "photos", fileIds: session.fileIds };
  if (!session.url) throw new Error(`Menu Session ${session.id} has no URL`);
  return { source: "url", url: session.url };
}

type ReadMenuOptions = {
  ai: AiProvider;
  toRead: MenuToRead;
  profile: FoodProfile;
  languageCode: string | null;
  downloadFile: DownloadFile;
  readSite: ReadSite;
};

export async function readMenu(options: ReadMenuOptions): Promise<Menu | undefined> {
  const menu = await readMenuContent(options);
  return menu && judgedFor(menu, options.profile);
}

function judgedFor(menu: Menu, profile: FoodProfile): Menu {
  const noGreatToTry = profile.adventurousness === "stick_to_favorites";
  const avoidedGreatToTry = profile.adventurousness === "surprise_me";
  return {
    ...menu,
    judgedFor: profileFingerprint(profile),
    items: menu.items.map((item) => {
      const forbidden = item.alcoholic === true && !drinksAlcohol(profile);
      const avoidedHere = hasAvoidedFoods(item);
      const { suits, greatToTry, ...rest } = item;
      return {
        ...rest,
        ...(suits && !forbidden && !avoidedHere ? { suits } : {}),
        ...(greatToTry && !forbidden && !noGreatToTry && (!avoidedHere || avoidedGreatToTry)
          ? { greatToTry }
          : {}),
      };
    }),
  };
}

async function readMenuContent({
  ai,
  toRead,
  profile,
  languageCode,
  downloadFile,
  readSite,
}: ReadMenuOptions): Promise<Menu | undefined> {
  if (toRead.source === "url") {
    const site = await readSite(toRead.url);
    const system = readingSystemPrompt(profile, languageCode);
    if (site && site.dishes.length > 0) return describeSiteMenu(ai, site, system);
    if (site && site.documents.length > 0) {
      const intro = `Here's the menu from ${toRead.url}, as a PDF. It may hold several menus (food, drinks, desserts): include every item of each once.`;
      return extractMenu(ai, documentContent(site.documents, intro), site.missing, system);
    }
    if (site && site.images.length > 0) {
      const intro = `The menu page ${toRead.url} shows its menu as pictures. They may include pictures that aren't the menu, and the same item twice: include each item once.`;
      return extractMenu(ai, photoContent(site.images, intro), site.missing, system);
    }
    const content: AiContent[] = site
      ? [
          { type: "text", text: `Here's the text of the menu pages from ${toRead.url}:` },
          ...site.texts.map((page) => ({
            type: "text" as const,
            text: `## ${page.name}\n${page.text}`,
          })),
        ]
      : [
          { type: "text", text: "Here's the menu link:" },
          { type: "url", url: toRead.url },
        ];
    return extractMenu(ai, content, site?.missing ?? [], system);
  }
  const photos = await Promise.all(toRead.fileIds.map((fileId) => downloadFile(fileId)));
  return extractMenu(
    ai,
    photoContent(
      photos,
      photos.length > 1
        ? "Here's the menu, in several photos. They may overlap or show the same page twice: include each item once."
        : "Here's the menu:",
    ),
    [],
    readingSystemPrompt(profile, languageCode),
  );
}

function documentContent(documents: Uint8Array[], intro: string): AiContent[] {
  return [
    { type: "text", text: intro },
    ...documents.map((document) => ({
      type: "document" as const,
      mediaType: "application/pdf" as const,
      data: Buffer.from(document).toString("base64"),
    })),
  ];
}

function photoContent(photos: Uint8Array[], intro: string): AiContent[] {
  return [
    { type: "text", text: intro },
    ...photos.map((photo) => ({
      type: "image" as const,
      mediaType: imageMediaType(photo),
      data: Buffer.from(photo).toString("base64"),
    })),
    {
      type: "text",
      text: "A photo may show the menu only in part: cut off, from afar, at an angle or a bit blurry. Save every item you can read, with its price when you can read it. Leave out items whose name is cut off or hidden, and photos that show no menu.",
    },
  ];
}

type SiteCategory = { id: string; name: string; dishes: { id: string; dish: SiteDish }[] };

async function describeSiteMenu(
  ai: AiProvider,
  site: SiteMenu,
  system: string,
): Promise<Menu | undefined> {
  const categories = siteCategories(site.dishes);
  const response = await ai.respond({
    system,
    messages: [
      {
        role: "user",
        content: [
          "The menu was read from a restaurant's website. Describe the place, sort every category into a part of the menu and judge the items for the User by calling describe_menu.",
          "",
          `Page title: ${site.title}`,
          ...(site.currency ? [`Currency code: ${site.currency}`] : []),
          "Categories (id | tab › category), each followed by its items (id | name | raw price | details):",
          ...categories.flatMap((category) => [
            `${category.id} | ${category.name}`,
            ...category.dishes.map(({ id, dish }) =>
              [
                `  ${id}`,
                dish.name,
                dish.price,
                ...(dish.details.length > 0
                  ? [dish.details.join(" · ").slice(0, MAX_SITE_DETAILS_LENGTH)]
                  : []),
              ].join(" | "),
            ),
          ]),
        ].join("\n"),
      },
    ],
    tools: [DESCRIBE_MENU_TOOL],
  });
  const input = toolInput(response.toolCalls, DESCRIBE_MENU_TOOL.name);
  if (!input) return undefined;
  const divisor = site.pricesInMinorUnits || input.priceDivisor === 100 ? 100 : 1;
  const median = medianPrice(site.dishes);
  const currency = text(input.currencyLabel) ?? site.currency ?? "";
  const sorted = new Map<string, { part: MenuPart; name?: string; alcoholic: boolean }>();
  for (const entry of list(input.categories)) {
    if (!isRecord(entry)) continue;
    const id = text(entry.id);
    const part = asPart(entry.part);
    const name = text(entry.name);
    if (id && part) {
      sorted.set(id, { part, ...(name ? { name } : {}), alcoholic: entry.alcoholic === true });
    }
  }
  const ids = (value: unknown) => new Set(list(value).map(text).filter(Boolean));
  const suits = ids(input.suits);
  const greatToTry = ids(input.greatToTry);
  const special = ids(input.special);
  const alcoholicItems = ids(input.alcoholicItems);
  const allergens = matchesById(input.allergens, "allergens");
  const avoided = matchesById(input.avoided, "avoided");
  return {
    place: asPlace(input.place),
    items: categories.flatMap((category) => {
      const sort = sorted.get(category.id);
      return category.dishes.map(({ id, dish }): MenuItem => {
        const part = sort?.part ?? "food";
        const price = formatPrice(dish.price, divisorFor(dish.price, divisor, median), currency);
        return {
          name: dish.name,
          ...(price ? { price } : {}),
          ...(dish.details.length > 0 ? { details: dish.details.join(" · ") } : {}),
          category: sort?.name ?? dish.category ?? dish.tab ?? site.title,
          part,
          ...judgement({
            alcoholic: part === "drinks" && (sort?.alcoholic === true || alcoholicItems.has(id)),
            suits: suits.has(id),
            greatToTry: greatToTry.has(id),
            special: special.has(id),
            allergens: allergens.get(id) ?? [],
            avoided: avoided.get(id) ?? [],
          }),
        };
      });
    }),
    missing: site.missing,
  };
}

function siteCategories(dishes: SiteDish[]): SiteCategory[] {
  const categories = new Map<string, SiteCategory>();
  for (const dish of dishes) {
    const name = [dish.tab, dish.category].filter(Boolean).join(" › ") || "Menu";
    const category = categories.get(name) ?? { id: `c${categories.size + 1}`, name, dishes: [] };
    category.dishes.push({ id: `i${dishes.indexOf(dish) + 1}`, dish });
    categories.set(name, category);
  }
  return [...categories.values()];
}

async function extractMenu(
  ai: AiProvider,
  content: AiContent[],
  missing: string[],
  system: string,
): Promise<Menu | undefined> {
  const response = await ai.respond({
    system,
    messages: [
      {
        role: "user",
        content: [
          ...content,
          {
            type: "text",
            text: "Save every item on this menu and judge it for the User with read_menu, or call menu_unreadable if you can't read it.",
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
        {
          name,
          ...(price ? { price } : {}),
          ...(details ? { details } : {}),
          category,
          part,
          ...judgement({
            alcoholic: part === "drinks" && item.alcoholic === true,
            suits: item.suits === true,
            greatToTry: item.greatToTry === true,
            special: item.special === true,
            allergens: strings(item.allergens),
            avoided: strings(item.avoided),
          }),
        },
      ];
    });
  });
  if (items.length === 0) return undefined;
  return { place: asPlace(input.place), items, missing };
}

function readingSystemPrompt(profile: FoodProfile, languageCode: string | null): string {
  const language = languageName(languageCode);
  return [
    "You read restaurant menus for Weekends, a Telegram bot that helps people decide what to order.",
    "Always answer by calling one of the tools you are given, never with plain text.",
    `Keep item names exactly as the menu writes them. Write the place's kind and cuisine and the category names in ${language}.`,
    pureLanguageRule(language),
    "Include every item once: don't skip, merge or summarise items, and skip entries that aren't items, like a heading repeated as an item.",
    "Menus often mark items with symbols explained in a legend (vegetarian, spicy, chef's tip, contains nuts). Use a legend when the menu shows one; never guess what an unexplained symbol means.",
    "",
    "How to judge items for the User:",
    "- suits: the items the User would most likely enjoy, about a quarter of each part of the menu at most. Never an item that breaks a rule.",
    "- greatToTry: 1 to 3 items across the whole menu, never the same as suits; none when the User sticks to favourites.",
    "- avoided: mark every item that probably contains one of the User's avoided foods.",
    "- allergens: mark every item that probably contains one of the User's allergies, even when the menu doesn't say so (e.g. pesto usually has nuts).",
    ...pickingRules(profile),
    "",
    profileText(profile),
  ].join("\n");
}

const MAJOR_UNIT_TYPO_RATIO = 50;

function medianPrice(dishes: SiteDish[]): number {
  const prices = dishes
    .map((dish) => Number(dish.price))
    .filter((price) => Number.isFinite(price) && price > 0)
    .toSorted((first, second) => first - second);
  return prices[Math.floor(prices.length / 2)] ?? 0;
}

function divisorFor(raw: string, divisor: number, median: number): number {
  const value = Number(raw);
  return divisor > 1 && value > 0 && value * MAJOR_UNIT_TYPO_RATIO < median ? 1 : divisor;
}

function formatPrice(raw: string, divisor: number, currency: string): string | undefined {
  const value = Number(raw);
  if (!Number.isFinite(value)) return [raw, currency].filter(Boolean).join(" ");
  if (value === 0) return undefined;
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

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function matchesById(value: unknown, key: string): Map<string, string[]> {
  const matches = new Map<string, string[]>();
  for (const entry of list(value)) {
    if (!isRecord(entry)) continue;
    const id = text(entry.id);
    const names = strings(entry[key]);
    if (id && names.length > 0) matches.set(id, names);
  }
  return matches;
}

function strings(value: unknown): string[] {
  return list(value).flatMap((entry) => text(entry) ?? []);
}

function judgement({
  alcoholic,
  suits,
  greatToTry,
  special,
  allergens,
  avoided,
}: Required<ItemJudgement>): ItemJudgement {
  return {
    ...(alcoholic ? { alcoholic } : {}),
    ...(suits && allergens.length === 0 && avoided.length === 0 ? { suits } : {}),
    ...(greatToTry && !suits && allergens.length === 0 ? { greatToTry } : {}),
    ...(special ? { special } : {}),
    ...(allergens.length > 0 ? { allergens } : {}),
    ...(avoided.length > 0 ? { avoided } : {}),
  };
}
