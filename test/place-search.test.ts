import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { type FoodProfileChanges, updateFoodProfile } from "../src/food-profile-store.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { sql } from "drizzle-orm";
import { findActiveMenuSession, saveMenu } from "../src/menu-sessions.js";
import { findMenuLink, rememberMenuLink } from "../src/place-menu-links.js";
import {
  conversationIn,
  describesItems,
  findsMenu,
  findsNoMenu,
  findsPlace,
  menuLink,
  menuUnreadable,
  picksMenuPhotos,
  readsMenu,
  saveProfile,
  says,
  scriptedAi,
} from "./fake-ai.js";
import { annsSpot, fakePlaces, placeNear } from "./fake-places.js";
import {
  ann,
  buttonsOf,
  buttonTapUpdate,
  commandUpdate,
  createTestBot,
  locationUpdate,
  sentTexts,
  textUpdate,
  voiceUpdate,
} from "./harness.js";
import { hears } from "./fake-transcriber.js";

const englishAnn = { ...ann, language_code: "en" };

const completeProfile: FoodProfileChanges = {
  diet: "omnivore",
  allergies: [],
  avoid: [],
  favoriteFoods: ["coffee"],
  spiceLevel: "mild",
  drinks: { alcohol: true, preferences: "wine" },
  adventurousness: "balanced",
};

async function annsUserId() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  return user.id;
}

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  await updateFoodProfile(testDatabase(), await annsUserId(), changes);
}

const nearHere = "0:25";
const louvreTap = `place:${nearHere}:cafe-1`;

const louvre = {
  id: "cafe-1",
  location: placeNear("cafe-1", "Café Louvre", 12).location,
  name: "Café Louvre",
  kind: "Café",
  address: "Národní 22, Praha 1",
  street: "Národní",
  city: "Praha",
  todayHours: "9:00 AM – 10:00 PM",
  openNow: true,
  phone: "+420 224 930 949",
  website: "https://www.cafelouvre.cz/",
  googleMapsUrl: "https://maps.google.com/?cid=123",
};

const louvreCard = [
  "📍 <b>Café Louvre</b>",
  "Café · Národní 22, Praha 1 · 12 m",
  "🕒 Today: 9:00 AM – 10:00 PM · open now",
  "📞 +420-224-930-949",
  '🌐 <a href="https://www.cafelouvre.cz/">cafelouvre.cz</a>',
  '🗺 <a href="https://maps.google.com/?cid=123">Google Maps</a>',
].join("\n");

const louvreMenuUrl = "https://www.cafelouvre.cz/menu";

const louvreMenu = {
  place: { name: "Café Louvre", kind: "café", cuisine: "Czech" },
  categories: [
    {
      name: "Breakfast",
      part: "food",
      items: [{ name: "Ham and eggs", price: "195 CZK", suits: true }],
    },
    { name: "Coffee", part: "drinks", items: [{ name: "Espresso", price: "65 CZK" }] },
  ],
};

const louvreSummary = [
  "On the menu:",
  "• 1 dish (1 suits you)",
  "• 1 drink",
  "💰 Dishes: 195 CZK",
  "",
  "<i>Tap a button, or just tell me what you'd like.</i>",
  "",
  '📗 Fresh menu from <a href="https://www.cafelouvre.cz/menu">cafelouvre.cz</a>',
].join("\n");

function editedTexts(bot: ReturnType<typeof createTestBot>) {
  return bot.calls
    .filter((call) => call.method === "editMessageText")
    .map((call) => call.payload.text);
}

async function afterLocationShared(
  bot: ReturnType<typeof createTestBot>,
  places: { searches: unknown[] },
) {
  await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
  bot.calls.length = 0;
  places.searches.length = 0;
}

async function louvreBot(...script: Parameters<typeof scriptedAi>) {
  const ai = scriptedAi(...script);
  const places = fakePlaces({
    nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] },
    details: { "cafe-1": louvre },
  });
  const bot = createTestBot({ ai, places });
  await afterLocationShared(bot, places);
  return { ai, places, bot };
}

function lastMessage(bot: ReturnType<typeof createTestBot>) {
  return bot.calls.filter((call) => call.method === "sendMessage").at(-1);
}

function buttonData(bot: ReturnType<typeof createTestBot>) {
  return buttonsOf(lastMessage(bot)).map((button) => [button.text, button.callback_data]);
}

describe("Place Search from a location", () => {
  it("looks within 25 m first and lists the Places nearest first, naming the street, with Not here", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      nearby: {
        25: [placeNear("bar-1", "U Zlatého tygra", 20), placeNear("cafe-1", "Café Louvre", 12)],
      },
    });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(places.searches).toEqual([{ center: annsSpot, radiusMeters: 25, languageCode: "en" }]);
    expect(sentTexts(bot)).toEqual([
      "📍 You're on <b>Karlova</b>. I found these places 👇 Which one are you at?",
    ]);
    expect(buttonData(bot)).toEqual([
      ["Café Louvre · 12 m", "place:0:25:cafe-1"],
      ["U Zlatého tygra · 20 m", "place:0:25:bar-1"],
      ["🔎 Not here", "next:25"],
    ]);
  });

  it("looks within 50 m and then 150 m by itself while nothing is found", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ nearby: { 150: [placeNear("cafe-1", "Café Louvre", 120)] } });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(places.searches.map((search) => search.radiusMeters)).toEqual([25, 50, 150]);
    expect(buttonData(bot)).toEqual([
      ["Café Louvre · 120 m", "place:0:150:cafe-1"],
      ["🔎 Not here", "next:150"],
    ]);
  });

  it("offers to search wider, within 500 m, when nothing is within 150 m", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces();
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(places.searches.map((search) => search.radiusMeters)).toEqual([25, 50, 150]);
    expect(sentTexts(bot)).toEqual([
      "🤷 I couldn't find any café, bar or restaurant within 150 m of you. Search wider, or send me the menu as a link or a photo 📸",
    ]);
    expect(buttonData(bot)).toEqual([["🔎 Search wider (500 m)", "next:150"]]);
  });

  it("shows only Places it hasn't shown yet when the User's Place isn't in the list", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const louvreNear = placeNear("cafe-1", "Café Louvre", 12);
    const tygr = placeNear("bar-1", "U Zlatého tygra", 40);
    const places = fakePlaces({ nearby: { 25: [louvreNear], 50: [louvreNear, tygr] } });
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    await bot.sendUpdate(buttonTapUpdate("next:25", englishAnn));

    expect(places.searches.map((search) => search.radiusMeters)).toEqual([25, 50]);
    expect(sentTexts(bot).at(-1)).toBe(
      "📍 Within 50 m I also found these places 👇 Which one are you at?\n\n✍️ Or just type or say the place's name and city.",
    );
    expect(buttonData(bot)).toEqual([
      ["U Zlatého tygra · 40 m", "place:25:50:bar-1"],
      ["🔎 Not here", "next:50"],
    ]);
  });

  it("lists a Place right where the User stands", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ nearby: { 25: [placeNear("cafe-1", "Café Louvre", 0)] } });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(buttonData(bot)[0]).toEqual(["Café Louvre · 0 m", "place:0:25:cafe-1"]);
  });

  it("keeps a Place Google returns just outside the radius for the next list, so it shows once", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const louvreNear = placeNear("cafe-1", "Café Louvre", 12);
    const edge = placeNear("bar-1", "U Zlatého tygra", 30);
    const places = fakePlaces({ nearby: { 25: [louvreNear, edge], 50: [louvreNear, edge] } });
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(buttonData(bot).map(([text]) => text)).toEqual(["Café Louvre · 12 m", "🔎 Not here"]);

    await bot.sendUpdate(buttonTapUpdate("next:25", englishAnn));

    expect(buttonData(bot).map(([text]) => text)).toEqual([
      "U Zlatého tygra · 30 m",
      "🔎 Not here",
    ]);
  });

  it("moves on to 150 m by itself when 50 m has nothing new", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const louvreNear = placeNear("cafe-1", "Café Louvre", 12);
    const places = fakePlaces({
      nearby: {
        25: [louvreNear],
        50: [louvreNear],
        150: [louvreNear, placeNear("bar-1", "U Zlatého tygra", 130)],
      },
    });
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    await bot.sendUpdate(buttonTapUpdate("next:25", englishAnn));

    expect(places.searches.map((search) => search.radiusMeters)).toEqual([25, 50, 150]);
    expect(buttonData(bot)).toEqual([
      ["U Zlatého tygra · 130 m", "place:25:150:bar-1"],
      ["🔎 Not here", "next:150"],
    ]);
  });

  it("offers to search wider when there's nothing new within 150 m", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const louvreNear = placeNear("cafe-1", "Café Louvre", 12);
    const places = fakePlaces({
      nearby: { 25: [louvreNear], 50: [louvreNear], 150: [louvreNear] },
    });
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    await bot.sendUpdate(buttonTapUpdate("next:25", englishAnn));

    expect(sentTexts(bot).at(-1)).toBe(
      "🤷 There's no other café, bar or restaurant within 150 m. Search wider, or send me the menu as a link or a photo 📸\n\n✍️ Or just type or say the place's name and city.",
    );
    expect(buttonData(bot)).toEqual([["🔎 Search wider (500 m)", "next:150"]]);
  });

  it("searches 500 m only when asked, shows only new Places there and offers nothing further", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const louvreNear = placeNear("cafe-1", "Café Louvre", 120);
    const places = fakePlaces({
      nearby: {
        150: [louvreNear],
        500: [
          placeNear("cafe-far", "Kavárna", 420),
          louvreNear,
          placeNear("bar-far", "U Fleků", 310),
        ],
      },
    });
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    await bot.sendUpdate(buttonTapUpdate("next:150", englishAnn));

    expect(places.searches.map((search) => search.radiusMeters)).toEqual([25, 50, 150, 500]);
    expect(sentTexts(bot).at(-1)).toBe(
      "📍 Within 500 m I also found these places 👇 Which one are you at?\n\n✍️ Or just type or say the place's name and city.",
    );
    expect(buttonData(bot)).toEqual([
      ["U Fleků · 310 m", "place:150:500:bar-far"],
      ["Kavárna · 420 m", "place:150:500:cafe-far"],
    ]);
  });

  it("says so when there's nothing new within 500 m either, with nothing further to offer", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces();
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    await bot.sendUpdate(buttonTapUpdate("next:150", englishAnn));

    expect(sentTexts(bot).at(-1)).toBe(
      "🤷 There's no other café, bar or restaurant within 500 m. Send me the menu as a link or a photo 📸\n\n✍️ Or just type or say the place's name and city.",
    );
    expect(buttonData(bot)).toEqual([]);
  });

  it("starts over from 25 m when the User shares a new location", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces();
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("next:150", englishAnn));
    places.searches.length = 0;

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(places.searches.map((search) => search.radiusMeters)).toEqual([25, 50, 150]);
  });

  it("shows the 5 nearest Places and keeps the rest behind a More button, without repeats", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const near = placeNear("cafe-1", "Café Louvre", 12);
    const ring = [70, 30, 40, 90, 140, 60, 35].map((meters) =>
      placeNear(`place-${meters}`, `Place ${meters}`, meters),
    );
    const places = fakePlaces({ nearby: { 25: [near], 50: [near], 150: [near, ...ring] } });
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("next:25", englishAnn));

    expect(buttonData(bot)).toEqual([
      ["Place 30 · 30 m", "place:25:150:place-30"],
      ["Place 35 · 35 m", "place:25:150:place-35"],
      ["Place 40 · 40 m", "place:25:150:place-40"],
      ["Place 60 · 60 m", "place:25:150:place-60"],
      ["Place 70 · 70 m", "place:25:150:place-70"],
      ["➕ 2 more places", "more:25:150"],
      ["🔎 Not here", "next:150"],
    ]);

    await bot.sendUpdate(buttonTapUpdate("more:25:150", englishAnn));

    expect(sentTexts(bot).at(-1)).toBe("📍 More places within 150 m 👇");
    expect(buttonData(bot)).toEqual([
      ["Place 90 · 90 m", "place:25:150:place-90"],
      ["Place 140 · 140 m", "place:25:150:place-140"],
    ]);
  });

  it("hides a pile of Places with no street pinned to one spot, but keeps a lone one", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { street: _street, ...pinned } = placeNear("junk-1", "Spotkanie", 14);
    const { street: _noStreet, ...kiosk } = placeNear("kiosk", "Park kiosk", 20);
    const places = fakePlaces({
      nearby: {
        25: [
          placeNear("matoka", "MATOKA", 24, "Slezská"),
          pinned,
          { ...pinned, id: "junk-2", name: "Sakora paruge" },
          { ...pinned, id: "junk-3", name: "Trejor" },
          kiosk,
        ],
      },
    });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(buttonData(bot).map(([text]) => text)).toEqual([
      "Park kiosk · 20 m",
      "MATOKA · 24 m",
      "🔎 Not here",
    ]);
  });

  it("apologises and suggests a link or a photo when Google Places fails", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ places: fakePlaces({ failing: true }) });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(sentTexts(bot)).toEqual([
      "😕 Sorry, I can't look up places right now. Send me a link to the menu or a photo of it 📸",
    ]);
  });
});

function replyMarkups(bot: ReturnType<typeof createTestBot>) {
  return bot.calls
    .filter((call) => call.method === "sendMessage")
    .map((call) => call.payload.reply_markup);
}

describe("Where the User's location is kept", () => {
  it("puts only meters in buttons, never coordinates", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      nearby: {
        25: Array.from({ length: 7 }, (_, index) =>
          placeNear(`place-${index}`, `Place ${index}`, 5 + index * 3),
        ),
        50: [placeNear("bar-1", "U Zlatého tygra", 40)],
      },
      details: { "place-0": { ...louvre, id: "place-0", openNow: false } },
    });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("more:0:25", englishAnn));
    await bot.sendUpdate(buttonTapUpdate("next:25", englishAnn));
    await bot.sendUpdate(buttonTapUpdate("place:0:25:place-0", englishAnn));

    const data = bot.calls.flatMap((call) => buttonsOf(call).map((button) => button.callback_data));
    expect(data).toEqual(expect.arrayContaining(["next:25", "more:0:25", "places:0:25"]));
    expect(data.filter((button) => /\d+\.\d+/.test(button))).toEqual([]);
    expect(places.searches.map((search) => [search.radiusMeters, search.center])).toEqual([
      [25, annsSpot],
      [25, annsSpot],
      [50, annsSpot],
    ]);
  });

  it("asks for the location again when the bot has restarted since the list was sent", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] } });
    await createTestBot({ places }).sendUpdate(locationUpdate(annsSpot, englishAnn));
    const restarted = createTestBot({ places });

    await restarted.sendUpdate(buttonTapUpdate("next:25", englishAnn));

    expect(sentTexts(restarted)).toEqual([
      "📍 This list is out of date. Tap “📍 I'm here” again and I'll look around once more.",
    ]);
    expect(places.searches).toHaveLength(1);
  });

  it("still shows a Place's card after a restart, without the distance", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ details: { "cafe-1": { ...louvre, openNow: false } } });
    const bot = createTestBot({ places });

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));

    expect(sentTexts(bot)[0]).toBe(
      louvreCard.replace(" · 12 m", "").replace("open now", "closed now"),
    );
  });

  it("keeps each User's location apart", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bob = { id: 43, first_name: "Bob", language_code: "en" };
    const bobsUser = await findOrCreateUser(testDatabase(), { ...bob, is_bot: false });
    await updateFoodProfile(testDatabase(), bobsUser.id, completeProfile);
    const bobsSpot = { latitude: 48.208_49, longitude: 16.372_08 };
    const places = fakePlaces();
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(locationUpdate(bobsSpot, bob));
    await bot.sendUpdate(buttonTapUpdate("next:150", englishAnn));

    expect(places.searches.at(-1)).toMatchObject({ radiusMeters: 500, center: annsSpot });
  });
});

describe("The I'm here button", () => {
  const hereKeyboard = {
    keyboard: [[{ text: "📍 I'm here", request_location: true }]],
    resize_keyboard: true,
    is_persistent: true,
  };
  const { drinks: _drinks, ...almostCompleteProfile } = completeProfile;

  it("appears once Onboarding completes and is absent before", async () => {
    const ai = scriptedAi(
      saveProfile({ diet: "omnivore" }),
      says("Any allergies?"),
      saveProfile({ drinks: { alcohol: true, preferences: "wine" } }),
      says("Thanks!"),
    );
    const bot = createTestBot({ ai });
    await bot.sendUpdate(commandUpdate("start", englishAnn));
    await bot.sendUpdate(textUpdate("I eat everything", englishAnn));
    await givenAnnsFoodProfile(almostCompleteProfile);

    await bot.sendUpdate(textUpdate("Wine", englishAnn));

    expect(replyMarkups(bot)).toEqual([undefined, undefined, undefined, hereKeyboard]);
    expect(sentTexts(bot).at(-1)).toContain("Your Food Profile is ready!");
  });

  it("comes back with /start once Onboarding is done", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(replyMarkups(bot)).toEqual([hereKeyboard]);
  });

  it("goes away when the Food Profile is reset", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot();

    await bot.sendUpdate(buttonTapUpdate("reset:confirm", englishAnn));

    expect(replyMarkups(bot)[0]).toEqual({ remove_keyboard: true });
  });
});

describe("Picking a Place", () => {
  it("sends only the Place Card, with a button to look for the menu", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await louvreBot();

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));

    expect(sentTexts(bot)).toEqual([louvreCard]);
    expect(buttonData(bot)).toEqual([
      ["📋 Find the menu", "find-menu:cafe-1"],
      ["↩️ Other places", `places:${nearHere}`],
    ]);
    expect(ai.requests).toEqual([]);
  });

  it("reads nothing until the User taps a Place, even when only one is found", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, places, bot } = await louvreBot();

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(buttonData(bot)[0]).toEqual(["Café Louvre · 12 m", `place:${nearHere}:cafe-1`]);
    expect(places.detailRequests).toEqual([]);
    expect(ai.requests).toEqual([]);
  });

  it("sends a Place Card, finds the Place's own menu online and answers it like a sent link", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(sentTexts(bot)).toEqual([
      louvreCard,
      "🔎 Looking for the menu of <b>Café Louvre</b> online…",
    ]);
    const card = bot.calls.find((call) => call.payload.text === louvreCard);
    expect(buttonsOf(card).map((button) => [button.text, button.callback_data])).toEqual([
      ["📋 Find the menu", "find-menu:cafe-1"],
      ["↩️ Other places", `places:${nearHere}`],
    ]);
    expect(card?.payload.link_preview_options).toEqual({ is_disabled: true });
    expect(editedTexts(bot)).toEqual([
      '📖 Found the menu on <a href="https://www.cafelouvre.cz/menu">cafelouvre.cz</a>, reading it…',
      louvreSummary,
    ]);
    const summary = bot.calls.filter((call) => call.method === "editMessageText").at(-1);
    expect(buttonsOf(summary).map((button) => button.text)).toEqual([
      "📋 Show full menu",
      "✨ What suits me",
    ]);
    const search = ai.requests[0];
    expect(search?.webSearch?.blockedDomains).toEqual(
      expect.arrayContaining(["glovoapp.com", "wolt.com", "bolt.eu"]),
    );
    expect(search?.messages[0]?.content).toEqual(
      expect.stringContaining(
        [
          "Name: Café Louvre",
          "Kind: Café",
          "Address: Národní 22, Praha 1",
          "Street: Národní",
          "City: Praha",
          "Phone: +420 224 930 949",
          "Website: https://www.cafelouvre.cz/",
        ].join("\n"),
      ),
    );
    expect(ai.requests[1]?.messages[0]?.content).toContainEqual({
      type: "url",
      url: louvreMenuUrl,
    });
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      source: "url",
      url: louvreMenuUrl,
      googlePlaceId: "cafe-1",
      menuSource: "own_website",
      sourceUrl: louvreMenuUrl,
      pending: false,
    });
  });

  it("says a Place open around the clock is open all day, with a phone number Telegram can call", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const allDay = {
      id: "cafe-1",
      name: "eMuffin",
      location: louvre.location,
      todayHours: "Open 24 hours",
      openAllDay: true,
      openNow: true,
      phone: "+420 737 237 675",
    };
    const ai = scriptedAi(findsNoMenu());
    const places = fakePlaces({ details: { "cafe-1": allDay } });
    const bot = createTestBot({ ai, places });
    await afterLocationShared(bot, places);

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));

    expect(sentTexts(bot)[0]).toBe(
      ["📍 <b>eMuffin</b>", "12 m", "🕒 Open around the clock", "📞 +420-737-237-675"].join("\n"),
    );
  });

  it("stops at a closed Place and asks whether to look for its menu anyway or pick another", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const closedLouvre = { ...louvre, openNow: false };
    const ai = scriptedAi();
    const places = fakePlaces({ details: { "cafe-1": closedLouvre } });
    const bot = createTestBot({ ai, places });
    await afterLocationShared(bot, places);

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));

    expect(sentTexts(bot)).toEqual([
      louvreCard.replace("open now", "closed now"),
      "🔒 <b>Café Louvre</b> is closed now. Should I still look for its menu, or do you want another place?",
    ]);
    expect(buttonData(bot)).toEqual([
      ["📋 Find the menu anyway", "find-menu:cafe-1"],
      ["↩️ Other places", `places:${nearHere}`],
    ]);
    expect(ai.requests).toEqual([]);
  });

  it("looks for a closed Place's menu when the User asks for it anyway", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );
    const places = fakePlaces({ details: { "cafe-1": { ...louvre, openNow: false } } });
    const bot = createTestBot({ ai, places });

    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(sentTexts(bot)).toEqual(["🔎 Looking for the menu of <b>Café Louvre</b> online…"]);
    expect(editedTexts(bot).at(-1)).toBe(louvreSummary);
  });

  it("shows the Places found again when the User wants another one", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot();

    await bot.sendUpdate(buttonTapUpdate(`places:${nearHere}`, englishAnn));

    expect(sentTexts(bot)).toEqual([
      "📍 You're on <b>Karlova</b>. I found these places 👇 Which one are you at?",
    ]);
    expect(buttonData(bot)[0]).toEqual(["Café Louvre · 12 m", louvreTap]);
  });

  it("accepts the Place's own site when Google lists no website but the site matches the Place", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { website: _website, ...withoutWebsite } = louvre;
    const ai = scriptedAi(
      findsMenu({
        url: "https://www.louvre-cafe.cz/",
        belongsBy: "own_website",
        matches: ["street"],
        cityMatches: true,
      }),
      readsMenu(louvreMenu),
      describesItems([]),
    );
    const bot = createTestBot({
      ai,
      places: fakePlaces({ details: { "cafe-1": withoutWebsite } }),
    });

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(ai.requests[0]?.messages[0]?.content).toEqual(
      expect.stringContaining("Website: none listed by Google"),
    );
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: "https://www.louvre-cafe.cz/",
      menuSource: "own_website",
    });
  });

  it("doesn't take a site's word that it's the Place's own when Google lists no website and nothing matches", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { website: _website, ...withoutWebsite } = louvre;
    const ai = scriptedAi(
      findsMenu({ url: "https://www.louvre-cafe.cz/", belongsBy: "own_website" }),
    );
    const bot = createTestBot({
      ai,
      places: fakePlaces({ details: { "cafe-1": withoutWebsite } }),
    });

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));

    expect(editedTexts(bot)).toEqual([expect.stringContaining("I couldn't find the menu")]);
  });

  it("says honestly when it can't find the menu, asks for a photo or a link and starts no Menu Session", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(findsNoMenu());

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));

    expect(sentTexts(bot)).toEqual([
      louvreCard,
      "🔎 Looking for the menu of <b>Café Louvre</b> online…",
    ]);
    expect(editedTexts(bot)).toEqual([
      "😕 I couldn't find the menu of <b>Café Louvre</b> online. Could you send me a photo of it or a link? 📸",
    ]);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toBeUndefined();
  });

  it.each([
    [
      "a delivery service",
      {
        url: "https://glovoapp.com/cz/en/prague/cafe-louvre",
        belongsBy: "matching_page",
        matches: ["street"],
        cityMatches: true,
      },
    ],
    [
      "a page that only shows the name and city",
      {
        url: "https://menus.example.com/louvre",
        belongsBy: "matching_page",
        matches: [],
        cityMatches: true,
      },
    ],
    [
      "a page for another city",
      {
        url: "https://menus.example.com/louvre",
        belongsBy: "matching_page",
        matches: ["phone"],
        cityMatches: false,
      },
    ],
    [
      "another site called the Place's own",
      { url: "https://cafe-louvre.fr/menu", belongsBy: "own_website" },
    ],
    [
      "a chain's menu for another city",
      { url: "https://chain.example.com/menu", belongsBy: "chain_website", cityMatches: false },
    ],
  ])("never uses %s", async (_name, found) => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(findsMenu(found));

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));

    expect(editedTexts(bot)).toEqual([expect.stringContaining("I couldn't find the menu")]);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toBeUndefined();
  });

  it.each([
    [
      "a page that shows the Place's name, city and phone",
      {
        url: "https://menus.example.com/louvre",
        belongsBy: "matching_page",
        matches: ["phone"],
        cityMatches: true,
      },
      "matching_page",
    ],
    [
      "a chain's menu for the same city",
      {
        url: "https://chain.example.com/praha/menu",
        belongsBy: "chain_website",
        cityMatches: true,
      },
      "chain_website",
    ],
    [
      "a menu the Place's website links to",
      { url: "https://louvre.choiceqr.com/menu", belongsBy: "linked_from_website" },
      "linked_from_website",
    ],
  ])("uses %s", async (_name, found, menuSource) => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(findsMenu(found), readsMenu(louvreMenu), describesItems([]));

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: found.url,
      menuSource,
    });
  });

  it("uses the menu of this very branch when a chain has one, not the chain's general menu", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(
      findsMenu({
        url: "https://chain.example.com/praha/menu",
        belongsBy: "chain_website",
        cityMatches: true,
        branchMenus: [
          { url: "https://chain.example.com/karlin/menu", branch: "Karlín, Křižíkova 12" },
          { url: "https://chain.example.com/narodni/menu", branch: "Narodni 22" },
        ],
      }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: "https://chain.example.com/narodni/menu",
      menuSource: "chain_website",
    });
  });

  it("uses this branch's menu on the Place's own website too", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(
      findsMenu({
        url: "https://www.cafelouvre.cz/menu",
        belongsBy: "own_website",
        branchMenus: [{ url: "https://www.cafelouvre.cz/narodni/menu", branch: "Národní" }],
      }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: "https://www.cafelouvre.cz/narodni/menu",
      menuSource: "own_website",
    });
  });

  it("keeps the chain's general menu when the branch menus are for other branches or other sites", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(
      findsMenu({
        url: "https://chain.example.com/praha/menu",
        belongsBy: "chain_website",
        cityMatches: true,
        branchMenus: [
          { url: "https://chain.example.com/karlin/menu", branch: "Karlín" },
          { url: "https://elsewhere.example.org/narodni", branch: "Národní 22" },
        ],
      }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: "https://chain.example.com/praha/menu",
    });
  });

  it.each(["application/pdf", "application/octet-stream"])(
    "reads a menu PDF the Place's website links to, served as %s, sending the whole file to the AI",
    async (contentType) => {
      await givenAnnsFoodProfile(completeProfile);
      const pdfUrl = "https://a.storyblok.com/f/1/x/louvre-menu-2026-08.pdf";
      const pdf = new Uint8Array(Buffer.from("%PDF-1.7 Café Louvre menu"));
      const ai = scriptedAi(
        findsMenu({ url: pdfUrl, belongsBy: "linked_from_website" }),
        readsMenu(louvreMenu),
        describesItems([]),
      );
      const places = fakePlaces({
        nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] },
        details: { "cafe-1": louvre },
      });
      const bot = createTestBot({
        ai,
        places,
        pages: { [pdfUrl]: { contentType, body: pdf } },
      });
      await afterLocationShared(bot, places);

      await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
      await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
      await bot.settle();

      expect(ai.requests[1]?.messages[0]?.content).toContainEqual({
        type: "document",
        mediaType: "application/pdf",
        data: Buffer.from(pdf).toString("base64"),
      });
      expect(editedTexts(bot).at(-1)).toEqual(
        expect.stringContaining(`📗 Fresh menu from <a href="${pdfUrl}">a.storyblok.com</a>`),
      );
      expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
        url: pdfUrl,
        menuSource: "linked_from_website",
      });
      expect(await findMenuLink(testDatabase(), "cafe-1")).toMatchObject({ url: pdfUrl });
    },
  );

  it("searches once more without a menu page it couldn't read, before the Maps photos", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const emptyMenuUrl = "https://www.cafelouvre.cz/dine-in-menu";
    const { ai, bot } = await louvreBot(
      findsMenu({ url: emptyMenuUrl, belongsBy: "own_website" }),
      menuUnreadable(),
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    const secondSearch = ai.requests[2];
    expect(secondSearch?.webSearch).toBeDefined();
    expect(secondSearch?.messages[0]?.content).toEqual(
      expect.stringContaining(`These pages were tried and have no readable menu:\n${emptyMenuUrl}`),
    );
    expect(editedTexts(bot)).toEqual([
      '📖 Found the menu on <a href="https://www.cafelouvre.cz/dine-in-menu">cafelouvre.cz</a>, reading it…',
      "🔎 Looking for the menu of <b>Café Louvre</b> online…",
      '📖 Found the menu on <a href="https://www.cafelouvre.cz/menu">cafelouvre.cz</a>, reading it…',
      louvreSummary,
    ]);
    expect(await findMenuLink(testDatabase(), "cafe-1")).toMatchObject({ url: louvreMenuUrl });
  });

  it("replaces the active Menu Session with the one it found", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const earlier = await saveMenu(
      testDatabase(),
      await annsUserId(),
      { source: "url", url: "https://example.com/earlier" },
      { pending: false },
    );
    const { bot } = await louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    const sessions = await testDatabase().query.menuSessions.findMany({
      orderBy: (session, { asc }) => asc(session.id),
    });
    expect(sessions.map((session) => [session.id, session.url, session.status])).toEqual([
      [earlier.id, "https://example.com/earlier", "closed"],
      [expect.any(Number), louvreMenuUrl, "active"],
    ]);
  });

  it("leaves the active Menu Session untouched when the User ignores the Places found", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const earlier = await saveMenu(
      testDatabase(),
      await annsUserId(),
      { source: "url", url: "https://example.com/earlier" },
      { pending: false },
    );
    const { bot } = await louvreBot();

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toEqual(earlier);
  });

  it("says something went wrong, not that there's no menu, when the menu search fails", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(new Error("Claude is down"));

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));

    expect(editedTexts(bot)).toEqual([
      "😕 Sorry, something went wrong on my side. Please try again.",
    ]);
  });

  it.each([
    "place:12:cafe-1",
    "further:50.08745:14.42067",
    "places:500:50.08745:14.42067",
    "places:500",
    "place:100:cafe-1",
  ])(
    "asks for the location again when a button from an older list (%s) is tapped",
    async (data) => {
      await givenAnnsFoodProfile(completeProfile);
      const { places, bot } = await louvreBot();

      await bot.sendUpdate(buttonTapUpdate(data, englishAnn));

      expect(sentTexts(bot)).toEqual([
        "📍 This list is out of date. Tap “📍 I'm here” again and I'll look around once more.",
      ]);
      expect(places.searches).toEqual([]);
    },
  );

  it("apologises when Google Places fails on the tap", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ places: fakePlaces({ failing: true }) });

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));

    expect(sentTexts(bot)).toEqual([
      "😕 Sorry, I can't look up places right now. Send me a link to the menu or a photo of it 📸",
    ]);
  });

  it("keeps no coordinates in the database after a full Place Search", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    const tables = await testDatabase().execute<{ tablename: string }>(
      sql`select tablename from pg_tables where schemaname = 'public'`,
    );
    const everything = [];
    for (const { tablename } of tables) {
      everything.push(
        ...(await testDatabase().execute(sql.raw(`select * from "public"."${tablename}"`))),
      );
    }
    const stored = JSON.stringify(everything);
    expect(stored).toContain(louvreMenuUrl);
    expect(stored).not.toContain("50.087");
    expect(stored).not.toContain("14.420");
  });
});

describe("Place Search during Onboarding", () => {
  const { drinks: _drinks, ...almostCompleteProfile } = completeProfile;

  it("saves the menu it finds as pending, like a menu link sent during Onboarding", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const { bot } = await louvreBot(findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }));

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));

    expect(editedTexts(bot).at(-1)).toMatch(/Got your menu![\s\S]*\n\n.*drink/);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: louvreMenuUrl,
      pending: true,
    });
  });
});

describe("Remembered menu links", () => {
  const englishBob = { id: 43, first_name: "Bob", language_code: "en" };

  async function givenBobsFoodProfile() {
    const bob = await findOrCreateUser(testDatabase(), { ...englishBob, is_bot: false });
    await updateFoodProfile(testDatabase(), bob.id, completeProfile);
  }

  it("reads a verified menu link fresh, without a web search, the next time any User picks the Place", async () => {
    await givenAnnsFoodProfile(completeProfile);
    await givenBobsFoodProfile();
    const { ai, bot } = await louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();
    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishBob));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishBob));
    await bot.settle();

    const bobsRequests = ai.requests.slice(3);
    expect(bobsRequests.map((request) => request.webSearch)).toEqual([undefined, undefined]);
    expect(bobsRequests[0]?.messages[0]?.content).toContainEqual({
      type: "url",
      url: louvreMenuUrl,
    });
    expect(editedTexts(bot).slice(2)).toEqual([
      '📖 Found the menu on <a href="https://www.cafelouvre.cz/menu">cafelouvre.cz</a>, reading it…',
      louvreSummary,
    ]);
    const bob = await findOrCreateUser(testDatabase(), { ...englishBob, is_bot: false });
    expect(await findActiveMenuSession(testDatabase(), bob.id)).toMatchObject({
      url: louvreMenuUrl,
      googlePlaceId: "cafe-1",
      menuSource: "own_website",
    });
  });

  it("forgets a remembered link that no longer gives a menu and runs the full search", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const earlier = await saveMenu(
      testDatabase(),
      await annsUserId(),
      { source: "url", url: "https://example.com/earlier" },
      { pending: false },
    );
    const oldMenuUrl = "https://www.cafelouvre.cz/old-menu";
    await rememberMenuLink(testDatabase(), {
      googlePlaceId: "cafe-1",
      placeName: "Café Louvre",
      url: oldMenuUrl,
      menuSource: "own_website",
    });
    const { ai, bot } = await louvreBot(
      menuUnreadable(),
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(ai.requests[0]?.messages[0]?.content).toContainEqual({ type: "url", url: oldMenuUrl });
    expect(ai.requests[1]?.webSearch).toBeDefined();
    expect(editedTexts(bot)).toEqual([
      '📖 Found the menu on <a href="https://www.cafelouvre.cz/old-menu">cafelouvre.cz</a>, reading it…',
      "🔎 Looking for the menu of <b>Café Louvre</b> online…",
      '📖 Found the menu on <a href="https://www.cafelouvre.cz/menu">cafelouvre.cz</a>, reading it…',
      louvreSummary,
    ]);
    const sessions = await testDatabase().query.menuSessions.findMany({
      orderBy: (session, { asc }) => asc(session.id),
    });
    expect(sessions.map((session) => [session.id, session.url, session.status])).toEqual([
      [earlier.id, "https://example.com/earlier", "closed"],
      [expect.any(Number), louvreMenuUrl, "active"],
    ]);
    expect(await findMenuLink(testDatabase(), "cafe-1")).toMatchObject({ url: louvreMenuUrl });
  });

  it("saves the link with the Place's name, but no menu content and no coordinates", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    const rows = await testDatabase().execute(sql`select * from place_menu_links`);
    expect(rows).toEqual([
      {
        google_place_id: "cafe-1",
        place_name: "Café Louvre",
        url: louvreMenuUrl,
        menu_source: "own_website",
        created_at: expect.anything(),
        updated_at: expect.anything(),
      },
    ]);
  });
});

function photoOf(name: string) {
  return {
    type: "image",
    mediaType: "image/jpeg",
    data: Buffer.from(`photo:${name}`).toString("base64"),
  };
}

describe("Menus from photos on Google Maps", () => {
  const photoNames = Array.from({ length: 12 }, (_, index) => `places/cafe-1/photos/p${index + 1}`);

  function louvreWithPhotosBot(...script: Parameters<typeof scriptedAi>) {
    const ai = scriptedAi(...script);
    const places = fakePlaces({
      nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] },
      details: { "cafe-1": { ...louvre, photos: photoNames } },
    });
    return { ai, places, bot: createTestBot({ ai, places }) };
  }

  it("searches only twice before the Maps photos, and never reads the same page again", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = louvreWithPhotosBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      menuUnreadable(),
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      picksMenuPhotos([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(ai.requests.map((request) => request.tools[0]?.name)).toEqual([
      "menu_found",
      "read_menu",
      "menu_found",
      "menu_photos",
    ]);
    expect(editedTexts(bot).at(-1)).toEqual(expect.stringContaining("I couldn't find the menu"));
  });

  it("reads only the Maps photos that show the menu when the web search finds nothing", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, places, bot } = louvreWithPhotosBot(
      findsNoMenu(),
      picksMenuPhotos([2, 4]),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(places.photoRequests).toEqual(photoNames.slice(0, 10));
    const picking = ai.requests[1]?.messages[0]?.content;
    expect(picking).toEqual(expect.arrayContaining(photoNames.slice(0, 10).map(photoOf)));
    const reading = ai.requests[2]?.messages[0]?.content;
    expect(reading).toEqual(
      expect.arrayContaining([photoOf(photoNames[1] ?? ""), photoOf(photoNames[3] ?? "")]),
    );
    expect(Array.isArray(reading) && reading.filter((part) => part.type === "image")).toHaveLength(
      2,
    );
    expect(editedTexts(bot)).toEqual([
      "📷 Looking for the menu in photos on Google Maps…",
      [
        "On the menu:",
        "• 1 dish (1 suits you)",
        "• 1 drink",
        "💰 Dishes: 195 CZK",
        "",
        "<i>Tap a button, or just tell me what you'd like.</i>",
        "",
        "📷 From photos on Google Maps, it may be outdated",
      ].join("\n"),
    ]);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      source: "photos",
      fileIds: [photoNames[1], photoNames[3]],
      googlePlaceId: "cafe-1",
      menuSource: "google_maps_photos",
      sourceUrl: null,
    });
  });

  it("tells the AI a Maps photo is a PNG when Google sends one", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const pngName = "places/cafe-1/photos/menu.png";
    const ai = scriptedAi(
      findsNoMenu(),
      picksMenuPhotos([1]),
      readsMenu(louvreMenu),
      describesItems([]),
    );
    const places = fakePlaces({
      nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] },
      details: { "cafe-1": { ...louvre, photos: [pngName] } },
    });
    const bot = createTestBot({ ai, places });

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    const imageTypes = ai.requests.slice(1, 3).flatMap((request) => {
      const content = request.messages[0]?.content;
      return Array.isArray(content)
        ? content.flatMap((part) => (part.type === "image" ? [part.mediaType] : []))
        : [];
    });
    expect(imageTypes).toEqual(["image/png", "image/png"]);
  });

  it("cuts the menu out of a Maps photo at full size when it's only part of the photo", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const boardName = "places/cafe-1/photos/board";
    const leftRed = await sharp({
      create: { width: 2000, height: 1000, channels: 3, background: { r: 200, g: 0, b: 0 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 1000, height: 1000, channels: 3, background: { r: 0, g: 0, b: 200 } },
          })
            .png()
            .toBuffer(),
          left: 1000,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    const ai = scriptedAi(
      findsNoMenu(),
      picksMenuPhotos([{ photo: 1, menuArea: { left: 0.6, top: 0.2, right: 0.9, bottom: 0.8 } }]),
      readsMenu(louvreMenu),
      describesItems([]),
    );
    const places = fakePlaces({
      nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] },
      details: { "cafe-1": { ...louvre, photos: [boardName] } },
      images: { [boardName]: leftRed },
    });
    const bot = createTestBot({ ai, places });

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    const reading = ai.requests[2]?.messages[0]?.content;
    const image = Array.isArray(reading)
      ? reading.find((part) => part.type === "image")
      : undefined;
    const crop = Buffer.from(image?.type === "image" ? image.data : "", "base64");
    const { width, height } = await sharp(crop).metadata();
    const { dominant } = await sharp(crop).stats();
    expect([width, height]).toEqual([960, 960]);
    expect(dominant.b).toBeGreaterThan(150);
    expect(dominant.r).toBeLessThan(50);
    expect(places.photoSizes).toEqual([1600, 4800]);
  });

  it("gives the honest answer and starts no Menu Session when no photo shows the menu", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = louvreWithPhotosBot(findsNoMenu(), picksMenuPhotos([]));

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));

    expect(editedTexts(bot)).toEqual([
      "📷 Looking for the menu in photos on Google Maps…",
      "😕 I couldn't find the menu of <b>Café Louvre</b> online. Could you send me a photo of it or a link? 📸",
    ]);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toBeUndefined();
  });

  it("never remembers Maps photos, so the next time the web search is tried first again", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = louvreWithPhotosBot(
      findsNoMenu(),
      picksMenuPhotos([1]),
      readsMenu(louvreMenu),
      describesItems([]),
      findsNoMenu(),
      picksMenuPhotos([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();
    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));

    expect(ai.requests[4]?.webSearch).toBeDefined();
    expect(await findMenuLink(testDatabase(), "cafe-1")).toBeUndefined();
  });

  it("downloads the Maps photos again when the menu is read again for a changed Food Profile", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { places, bot } = louvreWithPhotosBot(
      findsNoMenu(),
      picksMenuPhotos([3]),
      readsMenu(louvreMenu),
      describesItems([]),
      readsMenu(louvreMenu),
      describesItems([]),
    );
    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();
    await givenAnnsFoodProfile({ spiceLevel: "hot" });
    const session = await findActiveMenuSession(testDatabase(), await annsUserId());
    places.photoRequests.length = 0;

    await bot.sendUpdate(buttonTapUpdate(`menu:fullMenu:${session?.id}:1`, englishAnn));
    await bot.settle();

    expect(places.photoRequests).toEqual([photoNames[2]]);
  });
});

describe("Menu links Users send for a Place", () => {
  const englishBob = { id: 43, first_name: "Bob", language_code: "en" };

  async function bobsUserId() {
    const bob = await findOrCreateUser(testDatabase(), { ...englishBob, is_bot: false });
    await updateFoodProfile(testDatabase(), bob.id, completeProfile);
    return bob.id;
  }

  it("remembers a link on the Place's own website, sent after the menu wasn't found", async () => {
    await givenAnnsFoodProfile(completeProfile);
    await bobsUserId();
    const sentUrl = "https://www.cafelouvre.cz/jidelni-listek";
    const { ai, bot } = await louvreBot(
      findsNoMenu(),
      menuLink(sentUrl),
      readsMenu(louvreMenu),
      describesItems([]),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.sendUpdate(textUpdate(sentUrl, englishAnn));
    await bot.settle();
    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishBob));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishBob));
    await bot.settle();

    expect(ai.requests.slice(4).map((request) => request.webSearch)).toEqual([
      undefined,
      undefined,
    ]);
    expect(ai.requests[4]?.messages[0]?.content).toContainEqual({ type: "url", url: sentUrl });
    expect(await findMenuLink(testDatabase(), "cafe-1")).toMatchObject({
      url: sentUrl,
      menuSource: "own_website",
    });
  });

  it("remembers a link elsewhere whose menu names the Place", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const sentUrl = "https://qr-menus.example.com/louvre";
    const { bot } = await louvreBot(
      findsNoMenu(),
      menuLink(sentUrl),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.sendUpdate(textUpdate(sentUrl, englishAnn));
    await bot.settle();

    expect(await findMenuLink(testDatabase(), "cafe-1")).toMatchObject({
      url: sentUrl,
      menuSource: "sent_by_user",
    });
  });

  it.each([
    [
      "a menu of another Place",
      "https://qr-menus.example.com/slavia",
      { ...louvreMenu, place: { name: "Café Slavia", kind: "café" } },
    ],
    [
      "a menu that names no Place",
      "https://qr-menus.example.com/menu",
      { ...louvreMenu, place: {} },
    ],
    ["a delivery service", "https://glovoapp.com/cz/en/prague/cafe-louvre", louvreMenu],
  ])("reads but never remembers %s", async (_name, sentUrl, menu) => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(
      findsNoMenu(),
      menuLink(sentUrl),
      readsMenu(menu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(textUpdate(sentUrl, englishAnn));
    await bot.settle();

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: sentUrl,
    });
    expect(await findMenuLink(testDatabase(), "cafe-1")).toBeUndefined();
  });

  it("remembers nothing for a link sent without a Place Search before it", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreBot(
      menuLink(louvreMenuUrl),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(textUpdate(louvreMenuUrl, englishAnn));
    await bot.settle();

    expect(await testDatabase().execute(sql`select * from place_menu_links`)).toEqual([]);
  });

  it("remembers only for the Place waiting for its menu, once", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const firstUrl = "https://www.cafelouvre.cz/jidelni-listek";
    const secondUrl = "https://www.cafelouvre.cz/napoje";
    const { bot } = await louvreBot(
      findsNoMenu(),
      menuLink(firstUrl),
      readsMenu(louvreMenu),
      describesItems([]),
      menuLink(secondUrl),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(louvreTap, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.sendUpdate(textUpdate(firstUrl, englishAnn));
    await bot.settle();
    await bot.sendUpdate(textUpdate(secondUrl, englishAnn));
    await bot.settle();

    expect(await findMenuLink(testDatabase(), "cafe-1")).toMatchObject({ url: firstUrl });
  });
});

async function louvreByName(...script: Parameters<typeof scriptedAi>) {
  const ai = scriptedAi(findsPlace({ place: "Café Louvre", near: "Prague" }), says(""), ...script);
  const places = fakePlaces({
    named: { "Café Louvre, Prague": [placeNear("cafe-1", "Café Louvre", 12)] },
    details: { "cafe-1": louvre },
  });
  const bot = createTestBot({ ai, places });
  await bot.sendUpdate(textUpdate("Café Louvre in Prague", englishAnn));
  bot.calls.length = 0;
  return { ai, places, bot };
}

describe("Place Search by name", () => {
  const lokal = {
    id: "lokal-1",
    name: "Lokál Dlouhá",
    street: "Dlouhá",
    location: { latitude: 50.09, longitude: 14.426 },
  };

  it("searches for a Place the User names with its city and lists the matches as name-only buttons", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ named: { "Lokál, Prague": [lokal] } });
    const ai = scriptedAi(findsPlace({ place: "Lokál", near: "Prague" }), says(""));
    const bot = createTestBot({ ai, places });

    await bot.sendUpdate(textUpdate("menu of Lokál in Prague", englishAnn));

    expect(places.nameSearches).toEqual([{ query: "Lokál, Prague", languageCode: "en" }]);
    expect(sentTexts(bot)).toEqual(["🔎 I found these places 👇 Which one do you mean?"]);
    expect(buttonData(bot)).toEqual([["Lokál Dlouhá", "named:lokal-1"]]);
  });

  it("asks one short question instead of searching when it doesn't know where the Place is", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces();
    const ai = scriptedAi(findsPlace({ place: "Kofeinia" }), says("Which city is Kofeinia in?"));
    const bot = createTestBot({ ai, places });

    await bot.sendUpdate(textUpdate("what's good at Kofeinia?", englishAnn));

    expect(places.nameSearches).toEqual([]);
    expect(sentTexts(bot)).toEqual(["Which city is Kofeinia in?"]);
  });

  it("searches once the User answers the question with just the city", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ named: { "Kofeinia, Kyiv": [{ ...lokal, name: "Kofeinia" }] } });
    const ai = scriptedAi(
      findsPlace({ place: "Kofeinia" }),
      says("Which city is Kofeinia in?"),
      findsPlace({ place: "Kofeinia", near: "Kyiv" }),
      says(""),
    );
    const bot = createTestBot({ ai, places });
    await bot.sendUpdate(textUpdate("what's good at Kofeinia?", englishAnn));

    await bot.sendUpdate(textUpdate("Kyiv", englishAnn));

    expect(conversationIn(ai.requests[2])).toEqual([
      "user: what's good at Kofeinia?",
      "assistant: Which city is Kofeinia in?",
      "user: Kyiv",
    ]);
    expect(buttonData(bot)).toEqual([["Kofeinia", "named:lokal-1"]]);
  });

  it("searches near the location the bot holds when the User gives no location, nearest first, with twins' distance", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      named: {
        Starbucks: [
          placeNear("sb-far", "Starbucks", 1500, "Wenceslas Square"),
          placeNear("sb-near", "Starbucks", 300, "Národní"),
          placeNear("cafe-1", "Café Louvre", 12),
        ],
      },
    });
    const bot = createTestBot({
      ai: scriptedAi(findsPlace({ place: "Starbucks" }), says("")),
      places,
    });
    await afterLocationShared(bot, places);

    await bot.sendUpdate(textUpdate("menu of the Starbucks", englishAnn));

    expect(places.nameSearches).toEqual([
      { query: "Starbucks", near: annsSpot, languageCode: "en" },
    ]);
    expect(buttonData(bot)).toEqual([
      ["Café Louvre", "named:cafe-1"],
      ["Starbucks · 300 m", "named:sb-near"],
      ["Starbucks · 1.5 km", "named:sb-far"],
    ]);
  });

  it("searches where the User says, not where they are, and tells twins apart by street", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      named: {
        "Kofeinia, Kyiv": [
          { ...lokal, id: "k-1", name: "Kofeinia", street: "Khreshchatyk" },
          { ...lokal, id: "k-2", name: "Kofeinia", street: "Saksahanskoho" },
        ],
      },
    });
    const bot = createTestBot({
      ai: scriptedAi(findsPlace({ place: "Kofeinia", near: "Kyiv" }), says("")),
      places,
    });

    await bot.sendUpdate(textUpdate("Kofeinia in Kyiv", englishAnn));

    expect(places.nameSearches).toEqual([{ query: "Kofeinia, Kyiv", languageCode: "en" }]);
    expect(buttonData(bot)).toEqual([
      ["Kofeinia · Khreshchatyk", "named:k-1"],
      ["Kofeinia · Saksahanskoho", "named:k-2"],
    ]);
  });

  it("tells twins apart by street when the User names a city, even while a location is held", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      named: {
        "Kofeinia, Kyiv": [
          { ...lokal, id: "k-1", name: "Kofeinia", street: "Khreshchatyk" },
          { ...lokal, id: "k-2", name: "Kofeinia", street: "Saksahanskoho" },
        ],
      },
    });
    const bot = createTestBot({
      ai: scriptedAi(findsPlace({ place: "Kofeinia", near: "Kyiv" }), says("")),
      places,
    });
    await afterLocationShared(bot, places);

    await bot.sendUpdate(textUpdate("Kofeinia in Kyiv", englishAnn));
    await bot.sendUpdate(buttonTapUpdate("named-places", englishAnn));

    expect(places.nameSearches).toEqual([{ query: "Kofeinia, Kyiv", languageCode: "en" }]);
    expect(buttonData(bot)).toEqual([
      ["Kofeinia · Khreshchatyk", "named:k-1"],
      ["Kofeinia · Saksahanskoho", "named:k-2"],
    ]);
  });

  it("gives the same Place Card and menu as a nearby Place when the User taps a match", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await louvreByName(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate("named:cafe-1", englishAnn));
    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.settle();

    expect(sentTexts(bot)).toEqual([
      louvreCard.replace(" · 12 m", ""),
      "🔎 Looking for the menu of <b>Café Louvre</b> online…",
    ]);
    const card = bot.calls.find((call) => call.payload.text === louvreCard.replace(" · 12 m", ""));
    expect(buttonsOf(card).map((button) => button.callback_data)).toEqual([
      "find-menu:cafe-1",
      "named-places",
    ]);
    expect(editedTexts(bot).at(-1)).toBe(louvreSummary);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: louvreMenuUrl,
      googlePlaceId: "cafe-1",
    });
  });

  it("stops at a closed match and can show the matches again", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot, places } = await louvreByName();
    places.details = async () => ({ ...louvre, openNow: false });

    await bot.sendUpdate(buttonTapUpdate("named:cafe-1", englishAnn));

    expect(buttonData(bot)).toEqual([
      ["📋 Find the menu anyway", "find-menu:cafe-1"],
      ["↩️ Other places", "named-places"],
    ]);

    await bot.sendUpdate(buttonTapUpdate("named-places", englishAnn));

    expect(sentTexts(bot).at(-1)).toBe("🔎 I found these places 👇 Which one do you mean?");
    expect(buttonData(bot)).toEqual([["Café Louvre", "named:cafe-1"]]);
    expect(places.nameSearches).toHaveLength(1);
  });

  it("asks for the name again when the bot has restarted since the matches were sent", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot();

    await bot.sendUpdate(buttonTapUpdate("named-places", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "🔎 This list is out of date. Type or say the place's name again.",
    ]);
  });

  it("starts a Place Search during a Menu Session, while a question about the menu stays a follow-up", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(
      menuLink(louvreMenuUrl),
      readsMenu(louvreMenu),
      describesItems([]),
      says("The ham and eggs aren't spicy."),
      findsPlace({ place: "Lokál", near: "Prague" }),
      says(""),
    );
    const places = fakePlaces({ named: { "Lokál, Prague": [lokal] } });
    const bot = createTestBot({ ai, places });
    await bot.sendUpdate(textUpdate(louvreMenuUrl, englishAnn));
    await bot.settle();
    const session = await findActiveMenuSession(testDatabase(), await annsUserId());

    await bot.sendUpdate(textUpdate("are the ham and eggs spicy?", englishAnn));
    await bot.sendUpdate(textUpdate("and what about Lokál in Prague?", englishAnn));

    expect(sentTexts(bot).slice(-2)).toEqual([
      "The ham and eggs aren't spicy.",
      "🔎 I found these places 👇 Which one do you mean?",
    ]);
    expect(ai.requests.at(-1)?.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(["find_place", "recommend_from_menu"]),
    );
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      id: session?.id,
    });
  });

  it("understands a spoken request for a Place like a typed one", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ named: { "Lokál, Prague": [lokal] } });
    const ai = scriptedAi(findsPlace({ place: "Lokál", near: "Prague" }), says(""));
    const bot = createTestBot({
      ai,
      places,
      transcriber: hears({ "voice-file": "menu of Lokál in Prague" }),
    });

    await bot.sendUpdate(voiceUpdate(englishAnn));

    expect(conversationIn(ai.requests[0])).toEqual(["user: menu of Lokál in Prague"]);
    expect(buttonData(bot)).toEqual([["Lokál Dlouhá", "named:lokal-1"]]);
  });

  it("says so when nothing matches the name", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({
      ai: scriptedAi(findsPlace({ place: "Kofeinia", near: "Lviv" }), says("")),
      places: fakePlaces(),
    });

    await bot.sendUpdate(textUpdate("Kofeinia in Lviv", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "🤷 I couldn't find <b>Kofeinia, Lviv</b>. Check the name or the city, or send me the menu as a link or a photo 📸",
    ]);
  });

  it("apologises and suggests a link or a photo when Google Places fails", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({
      ai: scriptedAi(findsPlace({ place: "Lokál", near: "Prague" }), says("")),
      places: fakePlaces({ failing: true }),
    });

    await bot.sendUpdate(textUpdate("menu of Lokál in Prague", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("can't look up places")]);
  });

  it("tells the User they can type or say the name after Not here", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)], 50: [lokal] },
    });
    const bot = createTestBot({ places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    await bot.sendUpdate(buttonTapUpdate("next:25", englishAnn));

    expect(sentTexts(bot).at(-1)).toMatch(
      /\n\n✍️ Or just type or say the place's name and city\.$/,
    );
  });
});
