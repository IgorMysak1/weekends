export type Coordinates = { latitude: number; longitude: number };

export type NearbyPlace = {
  id: string;
  name: string;
  street?: string;
  kind?: string;
  rating?: number;
  location: Coordinates;
};

export type PlaceDetails = {
  id: string;
  name: string;
  location?: Coordinates;
  kind?: string;
  address?: string;
  street?: string;
  city?: string;
  todayHours?: string;
  openAllDay?: boolean;
  openNow?: boolean;
  phone?: string;
  website?: string;
  googleMapsUrl?: string;
  photos?: string[];
};

export type NearbySearch = {
  center: Coordinates;
  radiusMeters: number;
  languageCode: string | null;
};

export type NameSearch = {
  query: string;
  near?: Coordinates;
  languageCode: string | null;
};

export interface PlacesClient {
  nearby(search: NearbySearch): Promise<NearbyPlace[]>;
  byName(search: NameSearch): Promise<NearbyPlace[]>;
  details(placeId: string, languageCode: string | null): Promise<PlaceDetails>;
  photo(name: string, maxPixels: number): Promise<Uint8Array>;
}

export const FOOD_AND_DRINK_TYPES = [
  "restaurant",
  "cafe",
  "coffee_shop",
  "bar",
  "pub",
  "bakery",
  "fast_food_restaurant",
  "ice_cream_shop",
  "tea_house",
  "wine_bar",
  "food_court",
] as const;

const EARTH_RADIUS_METERS = 6_371_000;

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function distanceMeters(from: Coordinates, to: Coordinates): number {
  const latitudeChange = radians(to.latitude - from.latitude);
  const longitudeChange = radians(to.longitude - from.longitude);
  const haversine =
    Math.sin(latitudeChange / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitudeChange / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(haversine)));
}

export const PLACE_MENU_SOURCES = [
  "own_website",
  "linked_from_website",
  "matching_page",
  "chain_website",
] as const;

export type PlaceMenuSource = (typeof PLACE_MENU_SOURCES)[number];

export const REMEMBERED_MENU_SOURCES = [...PLACE_MENU_SOURCES, "sent_by_user"] as const;

export type RememberedMenuSource = (typeof REMEMBERED_MENU_SOURCES)[number];

export const PLACE_MENU_ORIGINS = [...REMEMBERED_MENU_SOURCES, "google_maps_photos"] as const;
