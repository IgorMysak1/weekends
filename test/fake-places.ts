import type {
  NameSearch,
  NearbyPlace,
  NearbySearch,
  PlaceDetails,
  PlacesClient,
} from "../src/places.js";

export type FakePlaces = PlacesClient & {
  searches: NearbySearch[];
  nameSearches: NameSearch[];
  detailRequests: string[];
  photoRequests: string[];
  photoSizes: number[];
};

export function fakePlaces({
  nearby = {},
  named = {},
  details = {},
  failing = false,
  images = {},
}: {
  nearby?: Record<number, NearbyPlace[]>;
  named?: Record<string, NearbyPlace[]>;
  details?: Record<string, PlaceDetails>;
  failing?: boolean;
  images?: Record<string, Uint8Array>;
} = {}): FakePlaces {
  const searches: NearbySearch[] = [];
  const nameSearches: NameSearch[] = [];
  const detailRequests: string[] = [];
  const photoRequests: string[] = [];
  const photoSizes: number[] = [];
  return {
    photoSizes,
    searches,
    nameSearches,
    detailRequests,
    photoRequests,
    async nearby(search) {
      searches.push(search);
      if (failing) throw new Error("Google Places is down");
      return nearby[search.radiusMeters] ?? [];
    },
    async byName(search) {
      nameSearches.push(search);
      if (failing) throw new Error("Google Places is down");
      return named[search.query] ?? [];
    },
    async details(placeId) {
      detailRequests.push(placeId);
      if (failing) throw new Error("Google Places is down");
      const found = details[placeId];
      if (!found) throw new Error(`No details scripted for ${placeId}`);
      return found;
    },
    async photo(name, maxPixels) {
      photoRequests.push(name);
      photoSizes.push(maxPixels);
      if (failing) throw new Error("Google Places is down");
      const image = images[name];
      if (image) return image;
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
