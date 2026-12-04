import { describe, expect, it } from "vitest";
import { createGooglePlaces } from "./google-places.js";

type SentRequest = { url: string; method: string; headers: Headers; body: unknown };

function fakeGoogle(answer: unknown, status = 200) {
  const sent: SentRequest[] = [];
  const fetchPage: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return Response.json(answer, { status });
  };
  return { sent, fetchPage };
}

const wednesdayNoonInPrague = () => new Date("2026-12-02T11:00:00Z");

describe("Google Places client", () => {
  it("searches nearby for the most popular Places that are mainly food and drink", async () => {
    const google = fakeGoogle({
      places: [
        {
          id: "ChIJcafe",
          displayName: { text: "Café Louvre", languageCode: "cs" },
          location: { latitude: 50.0815, longitude: 14.4185 },
          addressComponents: [
            { longText: "22", shortText: "22", types: ["street_number"] },
            { longText: "Národní", shortText: "Národní", types: ["route"] },
          ],
        },
        { id: "ChIJbare", displayName: { text: "Bare" }, location: { latitude: 1, longitude: 2 } },
      ],
    });
    const places = createGooglePlaces("maps-key", { fetchPage: google.fetchPage });

    const found = await places.nearby({
      center: { latitude: 50.0814, longitude: 14.4186 },
      radiusMeters: 25,
      languageCode: "uk-UA",
    });

    expect(found).toEqual([
      {
        id: "ChIJcafe",
        name: "Café Louvre",
        street: "Národní",
        location: { latitude: 50.0815, longitude: 14.4185 },
      },
      { id: "ChIJbare", name: "Bare", location: { latitude: 1, longitude: 2 } },
    ]);
    const [request] = google.sent;
    expect(request?.url).toBe("https://places.googleapis.com/v1/places:searchNearby");
    expect(request?.method).toBe("POST");
    expect(request?.headers.get("X-Goog-Api-Key")).toBe("maps-key");
    expect(request?.headers.get("X-Goog-FieldMask")).toBe(
      "places.id,places.displayName,places.location,places.addressComponents",
    );
    expect(request?.body).toEqual({
      includedPrimaryTypes: [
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
      ],
      maxResultCount: 20,
      rankPreference: "POPULARITY",
      languageCode: "uk",
      locationRestriction: {
        circle: { center: { latitude: 50.0814, longitude: 14.4186 }, radius: 25 },
      },
    });
  });

  it("searches by name for the 5 likeliest Places, leaning towards a location when given", async () => {
    const google = fakeGoogle({
      places: [
        {
          id: "ChIJkofeinia",
          displayName: { text: "Kofeinia" },
          location: { latitude: 50.4475, longitude: 30.5225 },
          addressComponents: [{ longText: "Khreshchatyk", types: ["route"] }],
          primaryTypeDisplayName: { text: "Coffee shop" },
          rating: 4.7,
        },
      ],
    });
    const places = createGooglePlaces("maps-key", { fetchPage: google.fetchPage });

    const found = await places.byName({
      query: "Kofeinia",
      near: { latitude: 50.45, longitude: 30.52 },
      languageCode: "uk-UA",
    });

    expect(found).toEqual([
      {
        id: "ChIJkofeinia",
        name: "Kofeinia",
        street: "Khreshchatyk",
        kind: "Coffee shop",
        rating: 4.7,
        location: { latitude: 50.4475, longitude: 30.5225 },
      },
    ]);
    const [request] = google.sent;
    expect(request?.url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(request?.method).toBe("POST");
    expect(request?.headers.get("X-Goog-FieldMask")).toBe(
      "places.id,places.displayName,places.location,places.addressComponents,places.primaryTypeDisplayName,places.rating",
    );
    expect(request?.body).toEqual({
      textQuery: "Kofeinia",
      pageSize: 5,
      languageCode: "uk",
      locationBias: {
        circle: { center: { latitude: 50.45, longitude: 30.52 }, radius: 5000 },
      },
    });
  });

  it("searches by name alone when no location is given", async () => {
    const google = fakeGoogle({});
    const places = createGooglePlaces("maps-key", { fetchPage: google.fetchPage });

    const found = await places.byName({ query: "Lokál, Prague", languageCode: null });

    expect(found).toEqual([]);
    expect(google.sent[0]?.body).toEqual({ textQuery: "Lokál, Prague", pageSize: 5 });
  });

  it("finds nothing when Google answers without places", async () => {
    const google = fakeGoogle({});
    const places = createGooglePlaces("maps-key", { fetchPage: google.fetchPage });

    await expect(
      places.nearby({
        center: { latitude: 1, longitude: 2 },
        radiusMeters: 50,
        languageCode: null,
      }),
    ).resolves.toEqual([]);
  });

  it("reads a Place's details, with today's hours in the Place's own time zone", async () => {
    const google = fakeGoogle({
      id: "ChIJcafe",
      displayName: { text: "Café Louvre" },
      primaryTypeDisplayName: { text: "Café" },
      shortFormattedAddress: "Národní 22, Praha 1",
      location: { latitude: 50.0815, longitude: 14.4185 },
      addressComponents: [
        { longText: "Národní", shortText: "Národní", types: ["route"] },
        { longText: "Praha", shortText: "Praha", types: ["locality", "political"] },
      ],
      utcOffsetMinutes: 60,
      currentOpeningHours: {
        openNow: true,
        weekdayDescriptions: [
          "Monday: 8:00 AM – 11:30 PM",
          "Tuesday: 8:00 AM – 11:30 PM",
          "Wednesday: 9:00 AM – 10:00 PM",
          "Thursday: 8:00 AM – 11:30 PM",
          "Friday: 8:00 AM – 11:30 PM",
          "Saturday: 9:00 AM – 11:30 PM",
          "Sunday: Closed",
        ],
      },
      internationalPhoneNumber: "+420 224 930 949",
      websiteUri: "https://www.cafelouvre.cz/",
      googleMapsUri: "https://maps.google.com/?cid=123",
      photos: [
        { name: "places/ChIJcafe/photos/first", widthPx: 4032, heightPx: 3024 },
        { name: "places/ChIJcafe/photos/second" },
        { widthPx: 10 },
      ],
    });
    const places = createGooglePlaces("maps-key", {
      fetchPage: google.fetchPage,
      now: wednesdayNoonInPrague,
    });

    const details = await places.details("ChIJcafe", "en");

    expect(details).toEqual({
      id: "ChIJcafe",
      name: "Café Louvre",
      location: { latitude: 50.0815, longitude: 14.4185 },
      kind: "Café",
      address: "Národní 22, Praha 1",
      street: "Národní",
      city: "Praha",
      todayHours: "9:00 AM – 10:00 PM",
      openNow: true,
      phone: "+420 224 930 949",
      website: "https://www.cafelouvre.cz/",
      googleMapsUrl: "https://maps.google.com/?cid=123",
      photos: ["places/ChIJcafe/photos/first", "places/ChIJcafe/photos/second"],
    });
    const [request] = google.sent;
    expect(request?.url).toBe("https://places.googleapis.com/v1/places/ChIJcafe?languageCode=en");
    expect(request?.headers.get("X-Goog-FieldMask")).toBe(
      "id,displayName,primaryTypeDisplayName,shortFormattedAddress,location,addressComponents,utcOffsetMinutes,currentOpeningHours,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,photos",
    );
  });

  it("uses the day it already is at the Place, even when it's still yesterday in UTC", async () => {
    const google = fakeGoogle({
      id: "ChIJtokyo",
      displayName: { text: "Kissa" },
      utcOffsetMinutes: 540,
      currentOpeningHours: {
        weekdayDescriptions: ["Monday: 1", "Tuesday: 2", "Wednesday: 3", "Thursday: 4"],
      },
    });
    const places = createGooglePlaces("maps-key", {
      fetchPage: google.fetchPage,
      now: () => new Date("2026-12-02T20:00:00Z"),
    });

    expect(await places.details("ChIJtokyo", null)).toEqual({
      id: "ChIJtokyo",
      name: "Kissa",
      todayHours: "4",
    });
  });

  it("knows a Place open around the clock", async () => {
    const google = fakeGoogle({
      id: "ChIJmuffin",
      displayName: { text: "eMuffin" },
      utcOffsetMinutes: 60,
      currentOpeningHours: {
        openNow: true,
        periods: [
          {
            open: { day: 3, hour: 0, minute: 0, truncated: true },
            close: { day: 2, hour: 23, minute: 59, truncated: true },
          },
        ],
        weekdayDescriptions: [
          "Monday: Open 24 hours",
          "Tuesday: Open 24 hours",
          "Wednesday: Open 24 hours",
        ],
      },
    });
    const places = createGooglePlaces("maps-key", {
      fetchPage: google.fetchPage,
      now: wednesdayNoonInPrague,
    });

    expect(await places.details("ChIJmuffin", "en")).toMatchObject({
      todayHours: "Open 24 hours",
      openAllDay: true,
      openNow: true,
    });
  });

  it("fails with Google's status, never with the request", async () => {
    const google = fakeGoogle({ error: { message: "API key not valid" } }, 400);
    const places = createGooglePlaces("maps-key", { fetchPage: google.fetchPage });

    await expect(
      places.nearby({
        center: { latitude: 50.0814, longitude: 14.4186 },
        radiusMeters: 25,
        languageCode: null,
      }),
    ).rejects.toThrow(/^Google Places answered 400: API key not valid$/);
  });

  it("downloads a Place's photo at the size asked for", async () => {
    const sent: { url: string; headers: Headers }[] = [];
    const places = createGooglePlaces("maps-key", {
      fetchPage: async (input, init) => {
        sent.push({ url: String(input), headers: new Headers(init?.headers) });
        return new Response(new Uint8Array([255, 216, 255]), {
          headers: { "content-type": "image/jpeg" },
        });
      },
    });

    const photo = await places.photo("places/ChIJcafe/photos/first", 1600);

    expect([...photo]).toEqual([255, 216, 255]);
    expect(sent.map((request) => request.url)).toEqual([
      "https://places.googleapis.com/v1/places/ChIJcafe/photos/first/media?maxWidthPx=1600&maxHeightPx=1600",
    ]);
    expect(sent[0]?.headers.get("X-Goog-Api-Key")).toBe("maps-key");
  });

  it("fails with Google's status when a photo can't be downloaded", async () => {
    const google = fakeGoogle({ error: { message: "Photo not found" } }, 404);
    const places = createGooglePlaces("maps-key", { fetchPage: google.fetchPage });

    await expect(places.photo("places/ChIJcafe/photos/gone", 1600)).rejects.toThrow(
      /^Google Places answered 404: Photo not found$/,
    );
  });
});
