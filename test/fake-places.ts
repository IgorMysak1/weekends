import type { NearbyPlace, NearbySearch, PlaceDetails, PlacesClient } from "../src/places.js";

export type FakePlaces = PlacesClient & { searches: NearbySearch[]; detailRequests: string[] };

export function fakePlaces({
  nearby = {},
  details = {},
  failing = false,
}: {
  nearby?: Record<number, NearbyPlace[]>;
  details?: Record<string, PlaceDetails>;
  failing?: boolean;
} = {}): FakePlaces {
  const searches: NearbySearch[] = [];
  const detailRequests: string[] = [];
  return {
    searches,
    detailRequests,
    async nearby(search) {
      searches.push(search);
      if (failing) throw new Error("Google Places is down");
      return nearby[search.radiusMeters] ?? [];
    },
    async details(placeId) {
      detailRequests.push(placeId);
      if (failing) throw new Error("Google Places is down");
      const found = details[placeId];
      if (!found) throw new Error(`No details scripted for ${placeId}`);
      return found;
    },
  };
}

export const annsSpot = { latitude: 50.087_451, longitude: 14.420_671 };

export function placeNear(
  id: string,
  name: string,
  metersNorth: number,
  street = "Karlova",
): NearbyPlace {
  return {
    id,
    name,
    street,
    location: {
      latitude: annsSpot.latitude + metersNorth / 111_195,
      longitude: annsSpot.longitude,
    },
  };
}
