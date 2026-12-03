import type { NearbyPlace, NearbySearch, PlaceDetails, PlacesClient } from "../src/places.js";

export type FakePlaces = PlacesClient & {
  searches: NearbySearch[];
  detailRequests: string[];
  photoRequests: string[];
};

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
  const photoRequests: string[] = [];
  return {
    searches,
    detailRequests,
    photoRequests,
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
    async photo(name) {
      photoRequests.push(name);
      if (failing) throw new Error("Google Places is down");
      const content = Buffer.from(`photo:${name}`);
      return name.endsWith(".png") ? Buffer.concat([PNG_SIGNATURE, content]) : content;
    },
  };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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
