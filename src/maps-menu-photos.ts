import type { AiContent, AiProvider, AiTool } from "./ai-provider.js";
import { isRecord, list } from "./ai-values.js";
import { imageMediaType } from "./image-type.js";
import type { PlaceDetails } from "./places.js";

export const MAX_MAPS_PHOTOS = 10;

export const MENU_PHOTOS_TOOL: AiTool = {
  name: "menu_photos",
  description: "Give the numbers of the photos that show the Place's menu.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      photos: {
        type: "array",
        items: { type: "integer" },
        description:
          "The numbers of the photos that show the menu itself (a printed menu, a menu board, a price list), clearly enough to read its items. Empty when none does.",
      },
    },
    required: ["photos"],
  },
};

export async function pickMenuPhotos({
  ai,
  place,
  photos,
}: {
  ai: AiProvider;
  place: PlaceDetails;
  photos: Uint8Array[];
}): Promise<number[]> {
  if (photos.length === 0) return [];
  const response = await ai.respond({
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `These are photos of ${place.name} from Google Maps.` },
          ...photos.flatMap((photo, index): AiContent[] => [
            { type: "text", text: `Photo ${index + 1}:` },
            {
              type: "image",
              mediaType: imageMediaType(photo),
              data: Buffer.from(photo).toString("base64"),
            },
          ]),
        ],
      },
    ],
    tools: [MENU_PHOTOS_TOOL],
  });
  const input = response.toolCalls.find((call) => call.name === MENU_PHOTOS_TOOL.name)?.input;
  if (!isRecord(input)) return [];
  const picked = list(input.photos).filter(
    (number): number is number =>
      Number.isInteger(number) && Number(number) >= 1 && Number(number) <= photos.length,
  );
  return [...new Set(picked)]
    .toSorted((first, second) => first - second)
    .map((number) => number - 1);
}

const SYSTEM_PROMPT = [
  "You look through photos of a restaurant, café or bar that people posted on Google Maps, to find its menu.",
  "Keep only the photos that show the menu itself, so an app can read its items and prices: a printed or handwritten menu, a menu board, a price list.",
  "Leave out photos of dishes, drinks, rooms, the outside and people, and menus too blurry or far away to read.",
  "Answer only by calling menu_photos.",
].join("\n");
