import { isRecord } from "./ai-values.js";
import {
  type Coordinates,
  FOOD_AND_DRINK_TYPES,
  type NearbyPlace,
  type PlaceDetails,
  type PlacesClient,
} from "./places.js";

const BASE_URL = "https://places.googleapis.com/v1";
const MAX_RESULTS = 20;
const MAX_NAME_RESULTS = 5;
const NAME_BIAS_RADIUS_METERS = 5000;
const NEARBY_FIELDS = ["id", "displayName", "location", "addressComponents"];
const NAME_FIELDS = [...NEARBY_FIELDS, "primaryTypeDisplayName", "rating"];
const DETAIL_FIELDS = [
  "id",
  "displayName",
  "primaryTypeDisplayName",
  "shortFormattedAddress",
  "location",
  "addressComponents",
  "utcOffsetMinutes",
  "currentOpeningHours",
  "nationalPhoneNumber",
  "internationalPhoneNumber",
  "websiteUri",
  "googleMapsUri",
  "photos",
];
const MILLISECONDS_PER_MINUTE = 60_000;

type GooglePlace = {
  id?: string;
  displayName?: { text?: string };
  primaryTypeDisplayName?: { text?: string };
  rating?: number;
  shortFormattedAddress?: string;
  location?: Coordinates;
  addressComponents?: { longText?: string; types?: string[] }[];
  utcOffsetMinutes?: number;
  currentOpeningHours?: {
    openNow?: boolean;
    periods?: { open?: { truncated?: boolean }; close?: { truncated?: boolean } }[];
    weekdayDescriptions?: string[];
  };
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  photos?: { name?: string }[];
};

export function createGooglePlaces(
  apiKey: string,
  {
    fetchPage = fetch,
    now = () => new Date(),
  }: { fetchPage?: typeof fetch; now?: () => Date } = {},
): PlacesClient {
  const call = async (url: string, fields: string[], init: RequestInit = {}) => {
    const response = await fetchPage(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": fields.join(","),
      },
    });
    const body: unknown = await response.json().catch(() => ({}));
    if (!response.ok) throw googleError(response, body);
    return body;
  };

  return {
    async nearby({ center, radiusMeters, languageCode }) {
      const body = await call(
        `${BASE_URL}/places:searchNearby`,
        NEARBY_FIELDS.map((field) => `places.${field}`),
        {
          method: "POST",
          body: JSON.stringify({
            includedPrimaryTypes: FOOD_AND_DRINK_TYPES,
            maxResultCount: MAX_RESULTS,
            rankPreference: "POPULARITY",
            ...(languageCode ? { languageCode: language(languageCode) } : {}),
            locationRestriction: {
              circle: {
                center: { latitude: center.latitude, longitude: center.longitude },
                radius: radiusMeters,
              },
            },
          }),
        },
      );
      return foundPlaces(body);
    },
    async byName({ query, near, languageCode }) {
      const body = await call(
        `${BASE_URL}/places:searchText`,
        NAME_FIELDS.map((field) => `places.${field}`),
        {
          method: "POST",
          body: JSON.stringify({
            textQuery: query,
            pageSize: MAX_NAME_RESULTS,
            ...(languageCode ? { languageCode: language(languageCode) } : {}),
            ...(near
              ? {
                  locationBias: {
                    circle: {
                      center: { latitude: near.latitude, longitude: near.longitude },
                      radius: NAME_BIAS_RADIUS_METERS,
                    },
                  },
                }
              : {}),
          }),
        },
      );
      return foundPlaces(body);
    },
    async details(placeId, languageCode) {
      const query = languageCode ? `?languageCode=${language(languageCode)}` : "";
      const place = (await call(
        `${BASE_URL}/places/${encodeURIComponent(placeId)}${query}`,
        DETAIL_FIELDS,
      )) as GooglePlace;
      return placeDetails(place, placeId, now());
    },
    async photo(name, maxPixels) {
      const size = `maxWidthPx=${maxPixels}&maxHeightPx=${maxPixels}`;
      const response = await fetchPage(`${BASE_URL}/${name}/media?${size}`, {
        headers: { "X-Goog-Api-Key": apiKey },
        redirect: "follow",
      });
      if (!response.ok) throw googleError(response, await response.json().catch(() => ({})));
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

function googleError(response: Response, body: unknown): Error {
  const message =
    isRecord(body) && isRecord(body.error) && typeof body.error.message === "string"
      ? body.error.message
      : response.statusText;
  return new Error(`Google Places answered ${response.status}: ${message}`);
}

function foundPlaces(body: unknown): NearbyPlace[] {
  const found = isRecord(body) && Array.isArray(body.places) ? body.places : [];
  return (found as GooglePlace[]).flatMap(nearbyPlace);
}

function nearbyPlace(place: GooglePlace): NearbyPlace[] {
  const name = place.displayName?.text;
  if (!place.id || !name || !place.location) return [];
  const street = component(place, "route");
  const kind = place.primaryTypeDisplayName?.text;
  return [
    {
      id: place.id,
      name,
      ...(street ? { street } : {}),
      ...(kind ? { kind } : {}),
      ...(typeof place.rating === "number" ? { rating: place.rating } : {}),
      location: { latitude: place.location.latitude, longitude: place.location.longitude },
    },
  ];
}

function placeDetails(place: GooglePlace, placeId: string, now: Date): PlaceDetails {
  const optional = {
    location: place.location
      ? { latitude: place.location.latitude, longitude: place.location.longitude }
      : undefined,
    kind: place.primaryTypeDisplayName?.text,
    address: place.shortFormattedAddress,
    street: component(place, "route"),
    city: component(place, "locality") ?? component(place, "postal_town"),
    todayHours: todayHours(place, now),
    openAllDay: isOpenAllDay(place) ? true : undefined,
    openNow: place.currentOpeningHours?.openNow,
    phone: place.internationalPhoneNumber ?? place.nationalPhoneNumber,
    website: place.websiteUri,
    googleMapsUrl: place.googleMapsUri,
    photos: place.photos?.flatMap((photo) => (photo.name ? [photo.name] : [])),
  };
  return {
    id: place.id ?? placeId,
    name: place.displayName?.text ?? "",
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
  };
}

function todayHours(place: GooglePlace, now: Date): string | undefined {
  const descriptions = place.currentOpeningHours?.weekdayDescriptions;
  if (!descriptions || place.utcOffsetMinutes === undefined) return undefined;
  const local = new Date(now.getTime() + place.utcOffsetMinutes * MILLISECONDS_PER_MINUTE);
  const mondayFirst = (local.getUTCDay() + 6) % 7;
  const description = descriptions[mondayFirst];
  if (!description) return undefined;
  const separator = description.indexOf(": ");
  return separator === -1 ? description : description.slice(separator + 2);
}

function isOpenAllDay(place: GooglePlace): boolean {
  const [period, ...others] = place.currentOpeningHours?.periods ?? [];
  if (!period?.open || others.length > 0) return false;
  return !period.close || (period.open.truncated === true && period.close.truncated === true);
}

function component(place: GooglePlace, type: string): string | undefined {
  return place.addressComponents?.find((part) => part.types?.includes(type))?.longText;
}

function language(languageCode: string): string {
  return languageCode.split("-")[0]?.toLowerCase() ?? languageCode;
}
