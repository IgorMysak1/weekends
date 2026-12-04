import { InlineKeyboard } from "grammy";
import type { PlaceQuery } from "./find-place-tool.js";
import { escapeHtml, link } from "./html.js";
import { messagesFor } from "./messages.js";
import {
  type Coordinates,
  distanceMeters,
  type NearbyPlace,
  type PlaceDetails,
  type PlacesClient,
} from "./places.js";

const AUTOMATIC_RADII_METERS = [25, 50, 150] as const;
const WIDER_RADIUS_METERS = 500;
const SHOWN_UP_TO_METERS = [0, ...AUTOMATIC_RADII_METERS] as const;
const SEARCH_RADII_METERS = [...AUTOMATIC_RADII_METERS, WIDER_RADIUS_METERS] as const;

export type SearchRadius = (typeof SEARCH_RADII_METERS)[number];
type ShownUpTo = (typeof SHOWN_UP_TO_METERS)[number];

export type SearchRing = { shownUpToMeters: ShownUpTo; radiusMeters: SearchRadius };

export type SearchArea = SearchRing & { center: Coordinates };

const NEAREST_SHOWN = 5;

const RING_PATTERN = `(${SHOWN_UP_TO_METERS.join("|")}):(${SEARCH_RADII_METERS.join("|")})`;

export const PLACES_DATA = new RegExp(`^places:${RING_PATTERN}$`);
export const MORE_PLACES_DATA = new RegExp(`^more:${RING_PATTERN}$`);
export const PLACE_DATA = new RegExp(String.raw`^place:${RING_PATTERN}:([\w-]+)$`);
export const NEXT_PLACES_DATA = new RegExp(`^next:(${SHOWN_UP_TO_METERS.join("|")})$`);
export const FIND_MENU_DATA = /^find-menu:([\w-]+)$/;
export const NAMED_PLACE_DATA = /^named:([\w-]+)$/;
export const NAMED_PLACES_DATA = "named-places";

const MAX_CALLBACK_DATA_BYTES = 64;

export type FoundPlace = NearbyPlace & { distanceMeters: number };

export function shownUpTo(meters: string): ShownUpTo {
  return SHOWN_UP_TO_METERS.find((candidate) => String(candidate) === meters) ?? 0;
}

export function ringFrom(shown: string, radius: string): SearchRing {
  return {
    shownUpToMeters: shownUpTo(shown),
    radiusMeters: SEARCH_RADII_METERS.find((candidate) => String(candidate) === radius) ?? 25,
  };
}

export async function searchFurther(
  places: PlacesClient,
  center: Coordinates,
  shownUpToMeters: ShownUpTo,
  languageCode: string | null,
): Promise<{ area: SearchArea; found: FoundPlace[] }> {
  const radii: readonly SearchRadius[] =
    shownUpToMeters === AUTOMATIC_RADII_METERS.at(-1)
      ? [WIDER_RADIUS_METERS]
      : AUTOMATIC_RADII_METERS.filter((radius) => radius > shownUpToMeters);
  let area: SearchArea = { center, shownUpToMeters, radiusMeters: radii[0] ?? WIDER_RADIUS_METERS };
  for (const radiusMeters of radii) {
    area = { center, shownUpToMeters, radiusMeters };
    const found = await searchArea(places, area, languageCode);
    if (found.length > 0) return { area, found };
  }
  return { area, found: [] };
}

function inRing(meters: number, { shownUpToMeters, radiusMeters }: SearchRing): boolean {
  const beyondShown = shownUpToMeters === 0 || meters > shownUpToMeters;
  return beyondShown && meters <= radiusMeters;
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
    .filter((place) => inRing(place.distanceMeters, area))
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
  if (hidden > 0) keyboard.text(messages.moreButton(hidden), `more:${ringData(area)}`).row();
  if (area.radiusMeters !== WIDER_RADIUS_METERS) {
    keyboard.text(messages.notHereButton, `next:${area.radiusMeters}`).row();
  }
  if (area.shownUpToMeters > 0) {
    return { text: messages.foundFurther(messages.radius(area.radiusMeters)), keyboard };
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
  ring: SearchRing,
  languageCode: string | null,
): InlineKeyboard {
  const messages = messagesFor(languageCode).places;
  const keyboard = new InlineKeyboard();
  for (const place of found) {
    const data = `place:${ringData(ring)}:${place.id}`;
    if (Buffer.byteLength(data) > MAX_CALLBACK_DATA_BYTES) continue;
    keyboard.text(`${place.name} · ${messages.distance(place.distanceMeters)}`, data).row();
  }
  return keyboard;
}

export function nameQuery({ place, near }: PlaceQuery): string {
  return near ? `${place}, ${near}` : place;
}

export type NamedPlaces = { found: NearbyPlace[]; searchedNear?: Coordinates };

export function namedPlaceList(
  { found, searchedNear }: NamedPlaces,
  languageCode: string | null,
): { text: string; keyboard: InlineKeyboard } {
  const messages = messagesFor(languageCode).places;
  const keyboard = new InlineKeyboard();
  for (const place of found) {
    const data = `named:${place.id}`;
    if (Buffer.byteLength(data) > MAX_CALLBACK_DATA_BYTES) continue;
    const twin = found.some((other) => other !== place && other.name === place.name);
    const detail = !twin
      ? undefined
      : searchedNear
        ? messages.distance(distanceMeters(searchedNear, place.location))
        : place.street;
    keyboard.text(detail ? `${place.name} · ${detail}` : place.name, data).row();
  }
  return { text: messages.foundByName, keyboard };
}

export function nearestFirst(found: NearbyPlace[], center: Coordinates): NearbyPlace[] {
  return found.toSorted(
    (first, second) =>
      distanceMeters(center, first.location) - distanceMeters(center, second.location),
  );
}

export function nothingFound(
  ring: SearchRing,
  languageCode: string | null,
): { text: string; keyboard?: InlineKeyboard } {
  const messages = messagesFor(languageCode).places;
  const radius = messages.radius(ring.radiusMeters);
  if (ring.radiusMeters === WIDER_RADIUS_METERS) return { text: messages.nothingAtAll(radius) };
  return {
    text:
      ring.shownUpToMeters === 0
        ? messages.nothingNearby(radius)
        : messages.nothingNewWithin(radius),
    keyboard: new InlineKeyboard().text(
      messages.searchWiderButton(messages.radius(WIDER_RADIUS_METERS)),
      `next:${ring.radiusMeters}`,
    ),
  };
}

export function nearbyPlacesData(ring: SearchRing): string {
  return `places:${ringData(ring)}`;
}

export function otherPlacesKeyboard(
  otherPlacesData: string,
  languageCode: string | null,
): InlineKeyboard {
  return new InlineKeyboard().text(
    messagesFor(languageCode).places.otherPlacesButton,
    otherPlacesData,
  );
}

export function placeCardKeyboard(
  place: PlaceDetails,
  otherPlacesData: string,
  languageCode: string | null,
): InlineKeyboard {
  const messages = messagesFor(languageCode).places;
  return new InlineKeyboard()
    .text(
      place.openNow === false ? messages.findMenuAnywayButton : messages.findMenuButton,
      `find-menu:${place.id}`,
    )
    .row()
    .text(messages.otherPlacesButton, otherPlacesData);
}

function ringData({ shownUpToMeters, radiusMeters }: SearchRing): string {
  return `${shownUpToMeters}:${radiusMeters}`;
}

export function placeCard(
  place: PlaceDetails,
  center: Coordinates | undefined,
  languageCode: string | null,
): string {
  const messages = messagesFor(languageCode).places;
  const distance = center && place.location ? distanceMeters(center, place.location) : undefined;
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
