import { InlineKeyboard } from "grammy";
import { escapeHtml, link } from "./html.js";
import { messagesFor } from "./messages.js";
import {
  type Coordinates,
  distanceMeters,
  type NearbyPlace,
  type PlaceDetails,
  type PlacesClient,
} from "./places.js";

export const NEARBY_RADII_METERS = [25, 50, 150];
export const FURTHER_RADII_METERS = [500, 1000];

export const PLACE_DATA = /^place:(\d+):([\w-]+)$/;
export const FURTHER_DATA = /^further:(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)$/;

const COORDINATE_DECIMALS = 5;

const MAX_CALLBACK_DATA_BYTES = 64;

export type FoundPlace = NearbyPlace & { distanceMeters: number };

export async function searchNearby(
  places: PlacesClient,
  center: Coordinates,
  languageCode: string | null,
  radii: number[],
): Promise<FoundPlace[]> {
  for (const radiusMeters of radii) {
    const found = await places.nearby({ center, radiusMeters, languageCode });
    if (found.length > 0) {
      return found
        .map((place) => ({ ...place, distanceMeters: distanceMeters(center, place.location) }))
        .toSorted((first, second) => first.distanceMeters - second.distanceMeters);
    }
  }
  return [];
}

export function placeList(
  found: FoundPlace[],
  languageCode: string | null,
  { further = false }: { further?: boolean } = {},
): { text: string; keyboard: InlineKeyboard } {
  const messages = messagesFor(languageCode).places;
  const street = found.find((place) => place.street)?.street;
  const keyboard = new InlineKeyboard();
  for (const place of found) {
    const data = `place:${place.distanceMeters}:${place.id}`;
    if (Buffer.byteLength(data) > MAX_CALLBACK_DATA_BYTES) continue;
    const sharesName = found.some(
      (other) => other !== place && other.name.toLowerCase() === place.name.toLowerCase(),
    );
    const label =
      further || sharesName
        ? `${place.name} · ${messages.distance(place.distanceMeters)}`
        : place.name;
    keyboard.text(label, data).row();
  }
  if (further) return { text: messages.foundFurther, keyboard };
  return {
    text: street ? messages.foundOnStreet(escapeHtml(street)) : messages.foundNearby,
    keyboard,
  };
}

export function searchFurtherKeyboard(
  center: Coordinates,
  languageCode: string | null,
): InlineKeyboard {
  const latitude = center.latitude.toFixed(COORDINATE_DECIMALS);
  const longitude = center.longitude.toFixed(COORDINATE_DECIMALS);
  return new InlineKeyboard().text(
    messagesFor(languageCode).places.searchFurtherButton,
    `further:${latitude}:${longitude}`,
  );
}

export function placeCard(
  place: PlaceDetails,
  distance: number,
  languageCode: string | null,
): string {
  const messages = messagesFor(languageCode).places;
  const about = [place.kind, place.address ?? place.street, messages.distance(distance)]
    .filter(Boolean)
    .map((part) => escapeHtml(String(part)))
    .join(" · ");
  const hours = [
    place.todayHours ? messages.todayHours(escapeHtml(place.todayHours)) : undefined,
    place.openNow === undefined ? undefined : place.openNow ? messages.openNow : messages.closedNow,
  ]
    .filter(Boolean)
    .join(" · ");
  return [
    `📍 <b>${escapeHtml(place.name)}</b>`,
    about,
    ...(hours ? [`🕒 ${hours}`] : []),
    ...(place.phone ? [`📞 ${escapeHtml(place.phone)}`] : []),
    ...(place.website ? [`🌐 ${link(place.website)}`] : []),
  ].join("\n");
}
