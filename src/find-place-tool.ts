import type { AiTool } from "./ai-provider.js";

export const FIND_PLACE_TOOL: AiTool = {
  name: "find_place",
  description:
    'Call this when the User wants a particular Place (restaurant, café, bar) by name or description, e.g. "menu of Lokál in Prague" or "what\'s good at Kofeinia on Khreshchatyk?". The app searches Google Maps and lets the User pick the Place, so write nothing yourself.',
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

export function findPlaceRule(locationHeld: boolean): string {
  const location = locationHeld
    ? "The app holds the User's current location, so when they give none, call find_place without near."
    : "The app doesn't know where the User is, so a location is required: when it's missing, ask one short question instead (e.g. \"Which city is Kofeinia in?\").";
  return `- If the User asks for a particular Place by name or description (its menu, what's good there), call find_place and write nothing. Use what they know, even partial. You need the Place's name or a searchable description, and a city, area or street; a country alone isn't enough. ${location} A question about the menu they're already looking at is not a Place request.`;
}

export function parsePlaceQuery(input: unknown): PlaceQuery | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { place, near } = input as Record<string, unknown>;
  if (typeof place !== "string" || !place.trim()) return undefined;
  const where = typeof near === "string" ? near.trim() : "";
  return where ? { place: place.trim(), near: where } : { place: place.trim() };
}
