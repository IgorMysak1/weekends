import type { AiContent, AiProvider, AiTool } from "./ai-provider.js";
import { isRecord, list } from "./ai-values.js";
import { imageMediaType } from "./image-type.js";
import { cropImage, type ImageArea } from "./image-editing.js";
import type { PlaceDetails, PlacesClient } from "./places.js";

export const MAX_MAPS_PHOTOS = 10;
export const PICKING_PHOTO_PIXELS = 1600;
const FULL_PHOTO_PIXELS = 4800;
const WHOLE_PHOTO_SHARE = 0.8;
const AREA_SIDES = ["left", "top", "right", "bottom"] as const;

const fraction = (description: string) => ({ type: "number", minimum: 0, maximum: 1, description });

export const MENU_PHOTOS_TOOL: AiTool = {
  name: "menu_photos",
  description: "Give the photos that show the Place's menu, and where the menu is in each.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      photos: {
        type: "array",
        description:
          "The photos where at least some menu items or prices can be read, even if the menu is only part of the photo. Empty when none.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            photo: { type: "integer", description: "The photo's number." },
            menuArea: {
              type: "object",
              additionalProperties: false,
              description:
                "Where the menu is in the photo, as fractions of its width and height from the top left corner. Leave out when the menu fills most of the photo.",
              properties: {
                left: fraction("Left edge of the menu, 0 to 1."),
                top: fraction("Top edge of the menu, 0 to 1."),
                right: fraction("Right edge of the menu, 0 to 1."),
                bottom: fraction("Bottom edge of the menu, 0 to 1."),
              },
              required: [...AREA_SIDES],
            },
          },
          required: ["photo"],
        },
      },
    },
    required: ["photos"],
  },
};

export type PickedPhoto = { index: number; area?: ImageArea };

export async function pickMenuPhotos({
  ai,
  place,
  photos,
}: {
  ai: AiProvider;
  place: PlaceDetails;
  photos: Uint8Array[];
}): Promise<PickedPhoto[]> {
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
  const picked = new Map<number, PickedPhoto>();
  for (const entry of list(input.photos)) {
    if (!isRecord(entry)) continue;
    const number = entry.photo;
    if (typeof number !== "number" || !Number.isInteger(number)) continue;
    if (number < 1 || number > photos.length || picked.has(number)) continue;
    const area = menuArea(entry.menuArea);
    picked.set(number, { index: number - 1, ...(area ? { area } : {}) });
  }
  return [...picked.values()].toSorted((first, second) => first.index - second.index);
}

function menuArea(value: unknown): ImageArea | undefined {
  if (!isRecord(value)) return undefined;
  const sides = AREA_SIDES.map((side) => value[side]);
  if (!sides.every((side) => typeof side === "number" && side >= 0 && side <= 1)) return undefined;
  const [left, top, right, bottom] = sides as number[];
  if (left === undefined || top === undefined || right === undefined || bottom === undefined) {
    return undefined;
  }
  if (right <= left || bottom <= top) return undefined;
  const wholePhoto = right - left >= WHOLE_PHOTO_SHARE && bottom - top >= WHOLE_PHOTO_SHARE;
  return wholePhoto ? undefined : { left, top, right, bottom };
}

const AREA_MARK = "#area=";

export function mapsPhotoId(name: string, area?: ImageArea): string {
  if (!area) return name;
  return `${name}${AREA_MARK}${AREA_SIDES.map((side) => area[side].toFixed(3)).join(",")}`;
}

export async function loadMapsPhoto(places: PlacesClient, photoId: string): Promise<Uint8Array> {
  const [name = "", areaText] = photoId.split(AREA_MARK);
  const [left, top, right, bottom] = (areaText ?? "").split(",").map(Number);
  if (left === undefined || top === undefined || right === undefined || bottom === undefined) {
    return places.photo(name, PICKING_PHOTO_PIXELS);
  }
  return cropImage(await places.photo(name, FULL_PHOTO_PIXELS), { left, top, right, bottom });
}

const SYSTEM_PROMPT = [
  "You look through photos of a restaurant, café or bar that people posted on Google Maps, to find its menu.",
  "Keep every photo where at least some menu items or prices can be read: a printed or handwritten menu, a menu board, a chalkboard, a price list, a menu lying on a table.",
  "Keep it even when the menu is only part of the photo, in the background, at an angle, cut off or a bit blurry, as long as some of it is readable.",
  "When the menu is only part of a photo, give its menuArea, a little generously, so the app can cut it out at full size and read it closely.",
  "Leave out photos with no readable menu text at all: only dishes, drinks, rooms, the outside or people.",
  "Answer only by calling menu_photos.",
].join("\n");
