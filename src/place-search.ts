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

export const SEARCH_RADII_METERS = [100, 500, 1000] as const;

export type SearchRadius = (typeof SEARCH_RADII_METERS)[number];

export type SearchArea = { center: Coordinates; radiusMeters: SearchRadius };

const NEAREST_SHOWN = 5;

const AREA_PATTERN = String.raw`(100|500|1000):(-?\d+\.\d+):(-?\d+\.\d+)`;

export const PLACES_DATA = new RegExp(`^places:${AREA_PATTERN}$`);
export const MORE_PLACES_DATA = new RegExp(`^more:${AREA_PATTERN}$`);
export const PLACE_DATA = new RegExp(String.raw`^place:${AREA_PATTERN}:([\w-]+)$`);
export const FIND_MENU_DATA = /^find-menu:([\w-]+)$/;

const COORDINATE_DECIMALS = 5;

const MAX_CALLBACK_DATA_BYTES = 64;

export type FoundPlace = NearbyPlace & { distanceMeters: number };

export function areaAround({ latitude, longitude }: Coordinates): SearchArea {
  return {
    center: { latitude: rounded(latitude), longitude: rounded(longitude) },
    radiusMeters: 100,
  };
}

export function areaFrom(radius: string, latitude: string, longitude: string): SearchArea {
  const radiusMeters = SEARCH_RADII_METERS.find((candidate) => String(candidate) === radius) ?? 100;
  return { center: { latitude: Number(latitude), longitude: Number(longitude) }, radiusMeters };
}

export function placesData(area: SearchArea): string {
  return `places:${areaData(area)}`;
}

export async function searchArea(
  places: PlacesClient,
  area: SearchArea,
  languageCode: string | null,
): Promise<FoundPlace[]> {
  const found = await places.nearby({
    center: area.center,
    radiusMeters: area.radiusMeters,
    languageCode,
  });
  return withoutPinnedPiles(found)
    .map((place) => ({ ...place, distanceMeters: distanceMeters(area.center, place.location) }))
    .toSorted((first, second) => first.distanceMeters - second.distanceMeters);
}

function spot({ location }: NearbyPlace): string {
  return `${location.latitude},${location.longitude}`;
}

function withoutPinnedPiles(found: NearbyPlace[]): NearbyPlace[] {
  const placesPerSpot = new Map<string, number>();
  for (const place of found)
    placesPerSpot.set(spot(place), (placesPerSpot.get(spot(place)) ?? 0) + 1);
  return found.filter((place) => place.street || placesPerSpot.get(spot(place)) === 1);
}

export function placeList(
  found: FoundPlace[],
  area: SearchArea,
  languageCode: string | null,
): { text: string; keyboard: InlineKeyboard } {
  const messages = messagesFor(languageCode).places;
  const keyboard = placeButtons(found.slice(0, NEAREST_SHOWN), area, languageCode);
  const hidden = found.length - NEAREST_SHOWN;
  if (hidden > 0) keyboard.text(messages.moreButton(hidden), `more:${areaData(area)}`).row();
  addWiderButtons(keyboard, area, languageCode);
  if (area.radiusMeters > 100) {
    return { text: messages.foundWithin(messages.radius(area.radiusMeters)), keyboard };
  }
  const street = found.find((place) => place.street)?.street;
  return {
    text: street ? messages.foundOnStreet(escapeHtml(street)) : messages.foundNearby,
    keyboard,
  };
}

export function morePlaces(
  found: FoundPlace[],
  area: SearchArea,
  languageCode: string | null,
): { text: string; keyboard: InlineKeyboard } {
  if (found.length <= NEAREST_SHOWN) return placeList(found, area, languageCode);
  const messages = messagesFor(languageCode).places;
  return {
    text: messages.morePlaces(messages.radius(area.radiusMeters)),
    keyboard: placeButtons(found.slice(NEAREST_SHOWN), area, languageCode),
  };
}

function placeButtons(
  found: FoundPlace[],
  area: SearchArea,
  languageCode: string | null,
): InlineKeyboard {
  const messages = messagesFor(languageCode).places;
  const keyboard = new InlineKeyboard();
  for (const place of found) {
    const data = `place:${areaData(area)}:${place.id}`;
    if (Buffer.byteLength(data) > MAX_CALLBACK_DATA_BYTES) continue;
    keyboard.text(`${place.name} · ${messages.distance(place.distanceMeters)}`, data).row();
  }
  return keyboard;
}

function addWiderButtons(keyboard: InlineKeyboard, area: SearchArea, languageCode: string | null) {
  const messages = messagesFor(languageCode).places;
  for (const radiusMeters of SEARCH_RADII_METERS.filter((radius) => radius > area.radiusMeters)) {
    keyboard
      .text(
        messages.upToButton(messages.radius(radiusMeters)),
        placesData({ center: area.center, radiusMeters }),
      )
      .row();
  }
}

export function nothingFound(
  area: SearchArea,
  languageCode: string | null,
): { text: string; keyboard?: InlineKeyboard } {
  const messages = messagesFor(languageCode).places;
  const text =
    area.radiusMeters === 100
      ? messages.nothingNearby
      : messages.nothingWithin(messages.radius(area.radiusMeters));
  const keyboard = new InlineKeyboard();
  addWiderButtons(keyboard, area, languageCode);
  return keyboard.inline_keyboard.length > 0 ? { text, keyboard } : { text };
}

export function otherPlacesKeyboard(area: SearchArea, languageCode: string | null): InlineKeyboard {
  return new InlineKeyboard().text(
    messagesFor(languageCode).places.otherPlacesButton,
    placesData(area),
  );
}

export function closedPlaceKeyboard(
  place: PlaceDetails,
  area: SearchArea,
  languageCode: string | null,
): InlineKeyboard {
  const messages = messagesFor(languageCode).places;
  return new InlineKeyboard()
    .text(messages.findMenuAnywayButton, `find-menu:${place.id}`)
    .row()
    .text(messages.otherPlacesButton, placesData(area));
}

function areaData({ center, radiusMeters }: SearchArea): string {
  const latitude = center.latitude.toFixed(COORDINATE_DECIMALS);
  const longitude = center.longitude.toFixed(COORDINATE_DECIMALS);
  return `${radiusMeters}:${latitude}:${longitude}`;
}

function rounded(coordinate: number): number {
  return Number(coordinate.toFixed(COORDINATE_DECIMALS));
}

export function placeCard(
  place: PlaceDetails,
  area: SearchArea,
  languageCode: string | null,
): string {
  const messages = messagesFor(languageCode).places;
  const distance = place.location ? distanceMeters(area.center, place.location) : undefined;
  const about = [
    place.kind,
    place.address ?? place.street,
    distance === undefined ? undefined : messages.distance(distance),
  ]
    .filter(Boolean)
    .map((part) => escapeHtml(String(part)))
    .join(" · ");
  const hours = place.openAllDay
    ? messages.openAllDay
    : [
        place.todayHours ? messages.todayHours(escapeHtml(place.todayHours)) : undefined,
        place.openNow === undefined
          ? undefined
          : place.openNow
            ? messages.openNow
            : messages.closedNow,
      ]
        .filter(Boolean)
        .join(" · ");
  return [
    `📍 <b>${escapeHtml(place.name)}</b>`,
    about,
    ...(hours ? [`🕒 ${hours}`] : []),
    ...(place.phone ? [`📞 ${escapeHtml(callablePhone(place.phone))}`] : []),
    ...(place.website ? [`🌐 ${link(place.website)}`] : []),
    ...(place.googleMapsUrl ? [`🗺 ${link(place.googleMapsUrl, messages.googleMaps)}`] : []),
  ].join("\n");
}

function callablePhone(phone: string): string {
  return phone
    .replaceAll(/[()]/g, "")
    .trim()
    .replaceAll(/[\s-]+/g, "-");
}
