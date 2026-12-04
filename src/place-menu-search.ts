import type { AiProvider, AiTool } from "./ai-provider.js";
import { isRecord, list } from "./ai-values.js";
import { siteHost } from "./html.js";
import { parseMenuUrl } from "./menu-received-tool.js";
import {
  PLACE_MENU_SOURCES,
  type PlaceDetails,
  type PlaceMenuSource,
  type RememberedMenuSource,
} from "./places.js";

export const BLOCKED_MENU_DOMAINS = [
  "glovoapp.com",
  "wolt.com",
  "bolt.eu",
  "ubereats.com",
  "deliveroo.com",
  "deliveroo.co.uk",
  "foodpanda.com",
  "foodora.com",
  "just-eat.com",
  "just-eat.co.uk",
  "justeat.com",
  "takeaway.com",
  "lieferando.de",
  "thuisbezorgd.nl",
  "pyszne.pl",
  "doordash.com",
  "grubhub.com",
  "seamless.com",
  "postmates.com",
  "rappi.com",
  "ifood.com.br",
  "talabat.com",
  "zomato.com",
  "swiggy.com",
  "grab.com",
  "foodpanda.pk",
  "damejidlo.cz",
  "foodora.cz",
  "rohlik.cz",
  "raketa.ua",
  "zakaz.ua",
  "tripadvisor.com",
  "yelp.com",
  "restaurantguru.com",
  "menu.am",
];

const MENU_MATCHES = ["street", "phone", "listed_link"] as const;

export const MENU_FOUND_TOOL: AiTool = {
  name: "menu_found",
  description:
    "Call this once you've found and checked the Place's menu page or PDF. The app reads the menu from it.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      url: {
        type: "string",
        description: "The menu page or PDF itself, as you opened it.",
      },
      belongsBy: {
        type: "string",
        enum: PLACE_MENU_SOURCES,
        description:
          "own_website: the page is on the Place's website. linked_from_website: the Place's website links to it. matching_page: elsewhere, but it shows the Place's name, its city and at least one of its matches. chain_website: the official menu of the chain the Place belongs to.",
      },
      matches: {
        type: "array",
        items: { type: "string", enum: MENU_MATCHES },
        description:
          "For matching_page, and own_website when Google lists no website: what on the page matches the Place: its street, its phone number, or a website or Instagram link that Google also lists.",
      },
      cityMatches: {
        type: "boolean",
        description:
          "For matching_page, chain_website, and own_website when Google lists no website: true when the page is for the Place's city.",
      },
      branchMenus: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            url: { type: "string" },
            branch: {
              type: "string",
              description:
                "The branch the page is for, as the page names it: its street or district.",
            },
          },
          required: ["url", "branch"],
        },
        description:
          "When the Place is one of several branches: every menu page you saw on the same site that is for one branch only.",
      },
    },
    required: ["url", "belongsBy"],
  },
};

export const MENU_NOT_FOUND_TOOL: AiTool = {
  name: "menu_not_found",
  description: "Call this when no page you found passes the checks.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: { reason: { type: "string", description: "A few words on why." } },
  },
};

export type FoundMenu = { url: string; source: PlaceMenuSource };

export async function findPlaceMenu({
  ai,
  place,
  tried,
}: {
  ai: AiProvider;
  place: PlaceDetails;
  tried: string[];
}): Promise<FoundMenu | undefined> {
  const response = await ai.respond({
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: [placeFacts(place), ...triedPages(tried)].join("\n\n") }],
    tools: [MENU_FOUND_TOOL, MENU_NOT_FOUND_TOOL],
    webSearch: { blockedDomains: BLOCKED_MENU_DOMAINS },
  });
  const call = response.toolCalls.find((toolCall) => toolCall.name === MENU_FOUND_TOOL.name);
  return call ? verifiedMenu(call.input, place) : undefined;
}

function verifiedMenu(input: unknown, place: PlaceDetails): FoundMenu | undefined {
  if (!isRecord(input)) return undefined;
  const url = parseMenuUrl(input);
  const source = PLACE_MENU_SOURCES.find((candidate) => candidate === input.belongsBy);
  if (!url || !source || isBlockedMenuSite(url)) return undefined;
  const matchesPlace =
    input.cityMatches === true &&
    list(input.matches).some((match) => MENU_MATCHES.some((known) => known === match));
  if (source === "own_website") {
    const onListedSite = place.website !== undefined && sameSite(url, place.website);
    if (!onListedSite && !(place.website === undefined && matchesPlace)) return undefined;
  }
  if (source === "chain_website" && input.cityMatches !== true) return undefined;
  if (source === "matching_page" && !matchesPlace) return undefined;
  return { url: branchMenu(input.branchMenus, url, place) ?? url, source };
}

const MIN_NAME_LENGTH = 3;

export function sentMenuSource(
  url: string,
  menuPlaceName: string | undefined,
  place: { placeName: string; website: string | null },
): RememberedMenuSource | undefined {
  if (isBlockedMenuSite(url)) return undefined;
  if (place.website && sameSite(url, place.website)) return "own_website";
  const named = comparable(menuPlaceName ?? "");
  const wanted = comparable(place.placeName);
  if (named.length < MIN_NAME_LENGTH || wanted.length < MIN_NAME_LENGTH) return undefined;
  return named.includes(wanted) || wanted.includes(named) ? "sent_by_user" : undefined;
}

function branchMenu(branchMenus: unknown, chainUrl: string, place: PlaceDetails) {
  const marks = branchMarks(place);
  for (const candidate of list(branchMenus)) {
    if (!isRecord(candidate) || typeof candidate.branch !== "string") continue;
    const url = parseMenuUrl(candidate);
    if (!url || siteHost(url) !== siteHost(chainUrl)) continue;
    const branch = comparable(candidate.branch);
    if (marks.some((mark) => branch.includes(mark))) return url;
  }
  return undefined;
}

function branchMarks(place: PlaceDetails): string[] {
  const districts = (place.address ?? "").split(",").slice(1);
  return [place.street, ...districts]
    .map((mark) => comparable((mark ?? "").replaceAll(/\d+(?:\s*\/\s*\d+)?/g, "")))
    .filter((mark) => mark.length >= 4 && mark !== comparable(place.city ?? ""));
}

function comparable(text: string): string {
  return text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/\s+/g, " ")
    .trim();
}

function isBlockedMenuSite(url: string): boolean {
  const host = siteHost(url);
  return BLOCKED_MENU_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function sameSite(url: string, website: string): boolean {
  const host = siteHost(url);
  const own = siteHost(website);
  return host === own || host.endsWith(`.${own}`) || own.endsWith(`.${host}`);
}

function triedPages(tried: string[]): string[] {
  if (tried.length === 0) return [];
  return [
    [
      "These pages were tried and have no readable menu:",
      ...tried,
      "Never give them again: find another page, or a PDF of the menu.",
    ].join("\n"),
  ];
}

function placeFacts(place: PlaceDetails): string {
  const facts = [
    ["Name", place.name],
    ["Kind", place.kind],
    ["Address", place.address],
    ["Street", place.street],
    ["City", place.city],
    ["Phone", place.phone],
    ["Website", place.website ?? "none listed by Google"],
  ].flatMap(([label, value]) => (value ? [`${label}: ${value}`] : []));
  return ["Find the menu of this Place. Google lists it as:", ...facts].join("\n");
}

const SYSTEM_PROMPT = [
  "You find a restaurant's, café's or bar's own menu on the web, so an app can read it.",
  "Search the web, open the pages that look like the menu, and check that the menu really belongs to this Place, not to another Place with the same name.",
  "",
  "A menu page counts only if one of these is true:",
  "- It's on the Place's own website (own_website), or the website links to it (linked_from_website), for example a QR-menu service. When Google lists no website, a site that is clearly the Place's own still counts as own_website, but only if it shows the Place's city and its street or phone number: give those in matches and cityMatches.",
  "- It shows the Place's name and is for the Place's city, and also shows at least one of: the Place's street, its phone number, or a website or Instagram link that Google also lists (matching_page).",
  "- It's the official menu of the chain the Place belongs to, for the same city (chain_website).",
  "When the Place is one of several branches, look for a menu of this very branch, and list every branch-only menu page you see in branchMenus, with the branch each is for.",
  "",
  "Never use delivery or ordering services (Glovo, Wolt, Bolt Food, Uber Eats, Foodpanda and the like) or review and aggregator sites (Tripadvisor, Yelp, Restaurant Guru and the like): their prices and items differ from the Place's.",
  "Menus are often a few clicks deep: behind a Menu link in the navigation or burger menu, or split into tabs per category. Open those links and give the page that holds the menu itself, not the home page, unless the menu is on the home page.",
  "Open the page before you give it, and give it only if it shows the dishes themselves, with their prices. A page with only section names (Starters, Nigiri, Drinks), a menu that appears only after the page runs scripts in a browser, or a booking or ordering form doesn't count: look further.",
  'Many Places publish their menu as PDF files, behind links such as "Other menus", "Download menu" or "Menu (PDF)", on their own site or on a file host the site links to. A PDF of the current main menu counts (linked_from_website when it\'s on a file host): give its own link, ending in .pdf.',
  "Prefer the full, current main menu (food and drinks) over a single dish, a lunch, kids', group or seasonal menu, or a PDF from an earlier year or season.",
  "When you've found a page that counts, call menu_found. When none does, call menu_not_found. Write nothing else.",
].join("\n");
