import { describe, expect, it } from "vitest";
import { type FoodProfileChanges, updateFoodProfile } from "../src/food-profile-store.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { sql } from "drizzle-orm";
import { findActiveMenuSession, saveMenu } from "../src/menu-sessions.js";
import {
  describesItems,
  findsMenu,
  findsNoMenu,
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
} from "./harness.js";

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

const louvre = {
  id: "cafe-1",
  name: "Café Louvre",
  kind: "Café",
  address: "Národní 22, Praha 1",
  street: "Národní",
  city: "Praha",
  todayHours: "9:00 AM – 10:00 PM",
  openNow: true,
  phone: "+420 224 930 949",
  website: "https://www.cafelouvre.cz/",
};

const louvreCard = [
  "📍 <b>Café Louvre</b>",
  "Café · Národní 22, Praha 1 · 12 m",
  "🕒 Today: 9:00 AM – 10:00 PM · open now",
  "📞 +420 224 930 949",
  '🌐 <a href="https://www.cafelouvre.cz/">cafelouvre.cz</a>',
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
  "📍 Café: <b>Café Louvre</b> · Czech",
  "",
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

function louvreBot(...script: Parameters<typeof scriptedAi>) {
  const ai = scriptedAi(...script);
  const places = fakePlaces({
    nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] },
    details: { "cafe-1": louvre },
  });
  return { ai, places, bot: createTestBot({ ai, places }) };
}

function lastMessage(bot: ReturnType<typeof createTestBot>) {
  return bot.calls.filter((call) => call.method === "sendMessage").at(-1);
}

function buttonData(bot: ReturnType<typeof createTestBot>) {
  return buttonsOf(lastMessage(bot)).map((button) => [button.text, button.callback_data]);
}

describe("Place Search from a location", () => {
  it("lists the Places nearby as name-only buttons under one message naming the street", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      nearby: {
        25: [placeNear("cafe-1", "Café Louvre", 12), placeNear("bar-1", "U Zlatého tygra", 20)],
      },
    });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(places.searches).toEqual([{ center: annsSpot, radiusMeters: 25, languageCode: "en" }]);
    expect(sentTexts(bot)).toEqual([
      "📍 Near <b>Karlova</b> I found these places. Which one are you at?",
    ]);
    expect(buttonData(bot)).toEqual([
      ["Café Louvre", "place:12:cafe-1"],
      ["U Zlatého tygra", "place:20:bar-1"],
    ]);
  });

  it("widens the search from 25 m to 50 m to 150 m until it finds something", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({ nearby: { 150: [placeNear("pub-1", "Lokál", 120)] } });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(places.searches.map((search) => search.radiusMeters)).toEqual([25, 50, 150]);
    expect(buttonData(bot)).toEqual([["Lokál", "place:120:pub-1"]]);
  });

  it("says plainly when nothing is found within 150 m", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ places: fakePlaces() });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(sentTexts(bot)).toEqual([
      "🤷 I couldn't find any café, bar or restaurant within 150 m of you. Send me the menu as a link or a photo instead 📸",
    ]);
    expect(buttonData(bot)).toEqual([
      ["🔎 Search further (up to 1 km)", "further:50.08745:14.42067"],
    ]);
  });

  it("searches further, up to 500 m and then 1 km, when the User asks", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      nearby: {
        1000: [placeNear("cafe-far", "Kavárna", 720), placeNear("bar-far", "U Fleků", 310)],
      },
    });
    const bot = createTestBot({ places });

    await bot.sendUpdate(buttonTapUpdate("further:50.08745:14.42067", englishAnn));

    expect(places.searches).toEqual([
      {
        center: { latitude: 50.087_45, longitude: 14.420_67 },
        radiusMeters: 500,
        languageCode: "en",
      },
      {
        center: { latitude: 50.087_45, longitude: 14.420_67 },
        radiusMeters: 1000,
        languageCode: "en",
      },
    ]);
    expect(sentTexts(bot)).toEqual([
      "📍 Further away I found these places. Which one do you want?",
    ]);
    expect(buttonData(bot)).toEqual([
      ["U Fleků · 310 m", "place:310:bar-far"],
      ["Kavárna · 720 m", "place:720:cafe-far"],
    ]);
  });

  it("says so when there's nothing within 1 km either", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ places: fakePlaces() });

    await bot.sendUpdate(buttonTapUpdate("further:50.08745:14.42067", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "🤷 There's no café, bar or restaurant within 1 km either. Send me the menu as a link or a photo 📸",
    ]);
    expect(buttonData(bot)).toEqual([]);
  });

  it("shows the distance on buttons whose names would otherwise be the same", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const places = fakePlaces({
      nearby: {
        25: [
          placeNear("costa-far", "Costa Coffee", 22),
          placeNear("costa-near", "Costa Coffee", 8),
          placeNear("lokal", "Lokál", 15),
        ],
      },
    });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(buttonData(bot)).toEqual([
      ["Costa Coffee · 8 m", "place:8:costa-near"],
      ["Lokál", "place:15:lokal"],
      ["Costa Coffee · 22 m", "place:22:costa-far"],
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
  it("reads nothing until the User taps a Place, even when only one is found", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, places, bot } = louvreBot();

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(buttonData(bot)).toEqual([["Café Louvre", "place:12:cafe-1"]]);
    expect(places.detailRequests).toEqual([]);
    expect(ai.requests).toEqual([]);
  });

  it("sends a Place Card, finds the Place's own menu online and answers it like a sent link", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));
    await bot.settle();

    expect(sentTexts(bot)).toEqual([
      louvreCard,
      "🔎 Looking for the menu of <b>Café Louvre</b> online…",
      louvreSummary,
    ]);
    expect(editedTexts(bot)).toEqual([
      '📖 Found the menu on <a href="https://www.cafelouvre.cz/menu">cafelouvre.cz</a>, reading it…',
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

  it("says honestly when it can't find the menu, asks for a photo or a link and starts no Menu Session", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = louvreBot(findsNoMenu());

    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));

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
    const { bot } = louvreBot(findsMenu(found));

    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));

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
    const { bot } = louvreBot(findsMenu(found), readsMenu(louvreMenu), describesItems([]));

    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));
    await bot.settle();

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: found.url,
      menuSource,
    });
  });

  it("replaces the active Menu Session with the one it found", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const earlier = await saveMenu(
      testDatabase(),
      await annsUserId(),
      { source: "url", url: "https://example.com/earlier" },
      { pending: false },
    );
    const { bot } = louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));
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
    const { bot } = louvreBot();

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toEqual(earlier);
  });

  it("says something went wrong, not that there's no menu, when the menu search fails", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = louvreBot(new Error("Claude is down"));

    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));

    expect(editedTexts(bot)).toEqual([
      "😕 Sorry, something went wrong on my side. Please try again.",
    ]);
  });

  it("apologises when Google Places fails on the tap", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ places: fakePlaces({ failing: true }) });

    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "😕 Sorry, I can't look up places right now. Send me a link to the menu or a photo of it 📸",
    ]);
  });

  it("keeps no coordinates in the database after a full Place Search", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = louvreBot(
      findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }),
      readsMenu(louvreMenu),
      describesItems([]),
    );

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));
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
    const { bot } = louvreBot(findsMenu({ url: louvreMenuUrl, belongsBy: "own_website" }));

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("place:12:cafe-1", englishAnn));

    expect(sentTexts(bot).at(-1)).toMatch(/Got your menu![\s\S]*\n\n.*drink/);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      url: louvreMenuUrl,
      pending: true,
    });
  });
});
