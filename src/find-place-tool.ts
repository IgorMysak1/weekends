import type { AiTool } from "./ai-provider.js";
import { placeLines } from "./conversation-state.js";
import type { ShownPlace } from "./database/schema.js";

export const FIND_PLACE_TOOL: AiTool = {
  name: "find_place",
  description:
    'Call this when the User wants a particular Place (restaurant, café, bar) by name or description, e.g. "menu of Lokál in Prague" or "what\'s good at Kofeinia on Khreshchatyk?". The app searches Google Maps and returns the Places found; then you write the message that goes above them, and the app shows them as buttons.',
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      place: {
        type: "string",
        description:
          "The Place's name, or a description close enough to search for (e.g. \"the ramen place\"), in the User's words.",
      },
      near: {
        type: "string",
        description:
          'Where the Place is, as the User said it: a city, an area or a street, with the city when known (e.g. "Khreshchatyk, Kyiv"). Never a country alone. Leave out only when the User gave no location and the app holds their location.',
      },
    },
    required: ["place"],
  },
};

export type PlaceQuery = { place: string; near?: string };

export const FIND_PLACE_RULE =
  "- If the User asks for a particular Place by name or description (its menu, what's good there), call find_place before writing anything. Use what they know, even partial. You need the Place's name or a searchable description, and a city, area or street; a country alone isn't enough. When the chat state gives the User's location and they name none, call find_place without near; when it doesn't, a location is required: if it's missing, ask one short question instead (e.g. \"Which city is Kofeinia in?\"). A question about the menu they're already looking at is not a Place request.";

export const PLACE_RULES = [
  FIND_PLACE_RULE,
  "- After find_place returns the Places found, write one or two short lines to go above them: say which one is probably the Place the User means and why (e.g. \"Probably Sticks'n'Sushi, the Copenhagen chain\"), or say honestly that none of them looks like what they described and ask them to describe it differently. Don't list the Places yourself: the app shows them as buttons right under your message. When the best match isn't first, also call order_place_list to put it first.",
  '- When the User picks one of the Places from the last Place list in words ("the second one", "the Copenhagen one", its name), call pick_place with its id and write nothing: the app shows its Place Card, just as if they had tapped it. If their words fit several Places, ask which one they mean. If there\'s no recent Place list, say so and ask them to name the Place or share their location.',
  "- Name Places only from the conversation, the chat state or tool results, and never make up what you showed the User earlier. When a reference is unclear, ask.",
];

export const ORDER_PLACE_LIST_TOOL: AiTool = {
  name: "order_place_list",
  description:
    "Call this right after find_place to change the order of the Places found, so the most likely one comes first. Places you leave out keep their order after the ones you list.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      placeIds: {
        type: "array",
        items: { type: "string" },
        description: "Ids of Places found by find_place, best match first.",
      },
    },
    required: ["placeIds"],
  },
};

export const PICK_PLACE_TOOL: AiTool = {
  name: "pick_place",
  description:
    "Call this when the User picks one of the Places from the last Place list in words instead of tapping it. The app shows its Place Card, so write nothing yourself.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      placeId: { type: "string", description: "The id of the Place, from the last Place list." },
    },
    required: ["placeId"],
  },
};

export function foundPlacesResult(found: ShownPlace[]): string {
  return [
    `Found ${found.length} ${found.length === 1 ? "Place" : "Places"}, in the order the app will show them:`,
    placeLines(found, { withRating: true }),
    "",
    "Now write the message that goes above them. Don't list them: the buttons do.",
  ].join("\n");
}

export function inOrder(found: ShownPlace[], placeIds: unknown): ShownPlace[] {
  const wanted = Array.isArray(placeIds) ? placeIds.filter((id) => typeof id === "string") : [];
  const first = wanted.flatMap((id) => found.filter((place) => place.id === id));
  return [...new Set([...first, ...found])];
}

export function parsePickedPlace(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { placeId } = input as Record<string, unknown>;
  return typeof placeId === "string" && placeId.trim() ? placeId.trim() : undefined;
}

export function parsePlaceQuery(input: unknown): PlaceQuery | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { place, near } = input as Record<string, unknown>;
  if (typeof place !== "string" || !place.trim()) return undefined;
  const where = typeof near === "string" ? near.trim() : "";
  return where ? { place: place.trim(), near: where } : { place: place.trim() };
}
