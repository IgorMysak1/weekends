import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { type FoodProfileChanges, updateFoodProfile } from "../src/food-profile-store.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import {
  compacts,
  conversationIn,
  costing,
  describesItems,
  findsNoMenu,
  findsPlace,
  menuLink as menuLinkOf,
  opensEarlierMenu,
  ordersPlaces,
  picksPlace,
  readsMenu,
  saveProfile,
  says,
  scriptedAi,
  stateIn,
  writesNoSummary,
} from "./fake-ai.js";
import { annsSpot, fakePlaces, placeNear } from "./fake-places.js";
import {
  ann,
  buttonsOf,
  buttonTapUpdate,
  commandUpdate,
  createTestBot,
  locationUpdate,
  photoUpdate,
  sentTexts,
  textUpdate,
} from "./harness.js";

const englishAnn = { ...ann, language_code: "en" };

const completeProfile: FoodProfileChanges = {
  diet: "omnivore",
  allergies: [],
  avoid: [],
  favoriteFoods: ["sushi"],
  spiceLevel: "medium",
  drinks: { alcohol: true, preferences: "wine" },
  adventurousness: "balanced",
};

const luchanoMenu = {
  place: { name: "Luchano", kind: "restaurant", cuisine: "Italian" },
  categories: [
    {
      name: "Soups",
      part: "food",
      items: [{ name: "Minestrone", price: "120 CZK", suits: true }],
    },
    { name: "Wine", part: "drinks", items: [{ name: "Chianti", price: "90 CZK" }] },
  ],
};

const luchanoDescriptions = describesItems([{ id: "i1", description: "Vegetable soup" }]);

const sticks = {
  ...placeNear("sushi-1", "Sticks'n'Sushi", 400, "Jungmannovo nám."),
  kind: "Sushi restaurant",
  rating: 4.6,
};
const sushiBar = {
  ...placeNear("sushi-2", "Sushi Bar Nagoya", 600, "Václavské nám."),
  kind: "Sushi restaurant",
  rating: 4.2,
};

async function annsUserId() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  return user.id;
}

async function givenAnnsFoodProfile() {
  await updateFoodProfile(testDatabase(), await annsUserId(), completeProfile);
}

async function withLuchanoMenu(bot: ReturnType<typeof createTestBot>) {
  await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "luchano-menu" }));
  await bot.settle();
}

describe("One Conversation", () => {
  it("keeps a Menu follow-up a follow-up after a Place Search and a Food Profile change in between", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(
      readsMenu(luchanoMenu),
      luchanoDescriptions,
      says("A thick Italian vegetable soup 🍲"),
      findsPlace({ place: "Lokál", near: "Prague" }),
      says("Here's Lokál 👇"),
      saveProfile({ spiceLevel: "hot" }),
      says("✏️ <b>Spice:</b> hot"),
      says("Chianti goes well with it 🍷"),
    );
    const places = fakePlaces({ named: { "Lokál, Prague": [placeNear("lokal-1", "Lokál", 0)] } });
    const bot = createTestBot({ ai, places });
    await withLuchanoMenu(bot);

    await bot.sendUpdate(textUpdate("What is minestrone?", englishAnn));
    await bot.sendUpdate(textUpdate("Is Lokál in Prague any good?", englishAnn));
    await bot.sendUpdate(textUpdate("I like it hot now", englishAnn));
    await bot.sendUpdate(textUpdate("And what to drink with the soup?", englishAnn));

    const last = ai.requests.at(-1);
    expect(conversationIn(last)).toEqual([
      "user: [sent a menu photo]",
      expect.stringMatching(/^assistant: \[Menu Summary\] Restaurant: Luchano/),
      "user: What is minestrone?",
      "assistant: A thick Italian vegetable soup 🍲",
      "user: Is Lokál in Prague any good?",
      "assistant: Here's Lokál 👇",
      expect.stringMatching(/^assistant: \[Place list\] 1\. Lokál — Karlova \(id: lokal-1\)$/),
      "user: I like it hot now",
      "assistant: ✏️ <b>Spice:</b> hot",
      "user: And what to drink with the soup?",
    ]);
    expect(last?.context).toContain("Minestrone");
    expect(sentTexts(bot).at(-1)).toBe("Chianti goes well with it 🍷");
  });

  it("remembers the Conversation after a restart", async () => {
    await givenAnnsFoodProfile();
    const before = createTestBot({ ai: scriptedAi(says("Ramen is a noodle soup 🍜")) });
    await before.sendUpdate(textUpdate("What is ramen?", englishAnn));

    const ai = scriptedAi(says("Try tonkotsu 🐷"));
    const after = createTestBot({ ai });
    await after.sendUpdate(textUpdate("Which kind should I try?", englishAnn));

    expect(conversationIn(ai.requests[0])).toEqual([
      "user: What is ramen?",
      "assistant: Ramen is a noodle soup 🍜",
      "user: Which kind should I try?",
    ]);
  });

  it("understands the first question after Onboarding in light of Onboarding", async () => {
    const ai = scriptedAi(
      saveProfile({ ...completeProfile, avoid: ["pork"] }),
      says("Thanks! 🙌"),
      says("You told me you don't eat pork 🙂"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("I eat everything except pork, love sushi", englishAnn));
    await bot.sendUpdate(textUpdate("Why did you mark me as no pork?", englishAnn));

    expect(conversationIn(ai.requests.at(-1))).toEqual([
      "user: I eat everything except pork, love sushi",
      "assistant: Thanks! 🙌",
      expect.stringMatching(/^assistant: \[Profile summary\] /),
      "user: Why did you mark me as no pork?",
    ]);
  });

  it("forgets the whole Conversation after /reset", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(says("Ramen is a noodle soup 🍜"), says("What do you eat?"));
    const bot = createTestBot({ ai });
    await bot.sendUpdate(textUpdate("What is ramen?", englishAnn));

    await bot.sendUpdate(buttonTapUpdate("reset:confirm", englishAnn));
    await bot.sendUpdate(textUpdate("Hi", englishAnn));

    expect(conversationIn(ai.requests.at(-1))).toEqual([
      "user: /reset",
      expect.stringMatching(/^assistant: .*Let's start with what you eat/s),
      "user: Hi",
    ]);
  });

  it("remembers the profile summary /profile showed", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(says("Sure 🌶️"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(commandUpdate("profile", englishAnn));
    await bot.sendUpdate(textUpdate("Change the spice level you just showed", englishAnn));

    expect(conversationIn(ai.requests[0])).toEqual([
      "user: /profile",
      expect.stringMatching(/^assistant: \[Profile summary\] .*Spice.*medium/s),
      "user: Change the spice level you just showed",
    ]);
  });
});

describe("What the bot remembers it showed", () => {
  it("remembers the Places it listed, with their numbers and ids, and which one was tapped", async () => {
    await givenAnnsFoodProfile();
    const louvre = placeNear("cafe-1", "Café Louvre", 12, "Národní");
    const places = fakePlaces({
      nearby: { 25: [louvre, placeNear("bar-1", "Bar Ono", 20, "Národní")] },
      details: { "cafe-1": { id: "cafe-1", name: "Café Louvre", kind: "Café", openNow: true } },
    });
    const ai = scriptedAi(says("It's open now ☕"));
    const bot = createTestBot({ ai, places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("place:0:25:cafe-1", englishAnn));
    await bot.sendUpdate(textUpdate("Is it open now?", englishAnn));

    expect(conversationIn(ai.requests[0])).toEqual([
      "user: [shared a location]",
      "assistant: [Place list] 1. Café Louvre — Národní — 12 m (id: cafe-1)\n2. Bar Ono — Národní — 20 m (id: bar-1)",
      "user: [tapped] Café Louvre from the list",
      expect.stringMatching(/^assistant: \[Place Card\] Café Louvre\n.*open now.*\(id: cafe-1\)$/s),
      "user: Is it open now?",
    ]);
  });

  it("never keeps the User's coordinates", async () => {
    await givenAnnsFoodProfile();
    const places = fakePlaces({ nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] } });
    const bot = createTestBot({ places });

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    const rows = await testDatabase().execute(sql`select * from conversation_entries`);
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(String(annsSpot.latitude).slice(0, 6));
    expect(stored).not.toContain(String(annsSpot.longitude).slice(0, 6));
  });
});

describe("What the bot remembers about a Menu search", () => {
  it("remembers the tap on Find the menu anyway and that the menu wasn't found, but not the status messages", async () => {
    await givenAnnsFoodProfile();
    const places = fakePlaces({
      nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12, "Národní")] },
      details: { "cafe-1": { id: "cafe-1", name: "Café Louvre", openNow: false } },
    });
    const ai = scriptedAi(findsNoMenu(), says("I couldn't find it online 😕"));
    const bot = createTestBot({ ai, places });
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("place:0:25:cafe-1", englishAnn));

    await bot.sendUpdate(buttonTapUpdate("find-menu:cafe-1", englishAnn));
    await bot.sendUpdate(textUpdate("Why didn't you find the menu?", englishAnn));

    const said = conversationIn(ai.requests.at(-1));
    expect(said.slice(-3)).toEqual([
      "user: [tapped] Find the menu of Café Louvre anyway",
      expect.stringMatching(/^assistant: \[Menu not found\] .*Café Louvre/s),
      "user: Why didn't you find the menu?",
    ]);
    expect(said.join("\n")).not.toContain("Looking for the menu");
  });
});

describe("What Claude knows right now", () => {
  it("keeps the system prompt and the tools the same from turn to turn, so they stay cached", async () => {
    await givenAnnsFoodProfile();
    const places = fakePlaces({ nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] } });
    const ai = scriptedAi(saveProfile({ spiceLevel: "hot" }), says("✏️ hot"), says("Hi 👋"));
    const bot = createTestBot({ ai, places });

    await bot.sendUpdate(textUpdate("I like it hot now", englishAnn));
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(textUpdate("Hi", englishAnn));

    expect(ai.requests[2]?.system).toBe(ai.requests[0]?.system);
    expect(ai.requests[2]?.tools).toEqual(ai.requests[0]?.tools);
    expect(ai.requests[2]?.cached).toBe(true);
    expect(stateIn(ai.requests[2])).toContain('"spiceLevel": "hot"');
  });

  it("tells Claude the current Place, the last list, the current Menu and roughly where the User is", async () => {
    await givenAnnsFoodProfile();
    const louvre = placeNear("cafe-1", "Café Louvre", 12, "Národní");
    const places = fakePlaces({
      nearby: { 25: [louvre] },
      details: { "cafe-1": { id: "cafe-1", name: "Café Louvre", openNow: true } },
    });
    const ai = scriptedAi(readsMenu(luchanoMenu), luchanoDescriptions, says("Yes, it's close 👍"));
    const bot = createTestBot({ ai, places });
    await withLuchanoMenu(bot);

    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));
    await bot.sendUpdate(buttonTapUpdate("place:0:25:cafe-1", englishAnn));
    await bot.sendUpdate(textUpdate("Is it close?", englishAnn));

    const state = stateIn(ai.requests.at(-1));
    expect(state).toContain("Current Place: Café Louvre (id: cafe-1)");
    expect(state).toContain("1. Café Louvre — Národní — 12 m (id: cafe-1)");
    expect(state).toContain("Current Menu: Luchano");
    expect(state).toMatch(/Location: near Národní, shared (0|1) min ago/);
    expect(state).not.toContain(String(annsSpot.latitude).slice(0, 6));
  });

  it("forgets the list, the Place and the location after 3 hours of silence, but keeps the Menu", async () => {
    await givenAnnsFoodProfile();
    const places = fakePlaces({ nearby: { 25: [placeNear("cafe-1", "Café Louvre", 12)] } });
    const ai = scriptedAi(readsMenu(luchanoMenu), luchanoDescriptions, says("Hi 👋"));
    const bot = createTestBot({ ai, places });
    await withLuchanoMenu(bot);
    await bot.sendUpdate(locationUpdate(annsSpot, englishAnn));

    await testDatabase().execute(
      sql`update conversation_entries set created_at = now() - interval '4 hours'`,
    );
    await bot.agedLocations(4 * 60);
    await bot.sendUpdate(textUpdate("Hi again", englishAnn));

    const state = stateIn(ai.requests.at(-1));
    expect(state).not.toContain("Café Louvre");
    expect(state).toContain("Location: unknown");
    expect(state).toContain("Current Menu: Luchano");
  });
});

function lastToolResult(request: { messages: { content: unknown }[] } | undefined): string {
  const content = request?.messages.at(-1)?.content;
  if (!Array.isArray(content)) return "";
  const result = content.find((part: { type: string }) => part.type === "tool_result");
  return result?.content ?? "";
}

function buttonTexts(bot: ReturnType<typeof createTestBot>) {
  const sent = bot.calls.filter((call) => call.method === "sendMessage").at(-1);
  return buttonsOf(sent).map((button) => button.text);
}

const sushiPlaces = fakePlaces({
  named: { "sushi near the LEGO store, Prague": [sushiBar, sticks] },
  details: {
    "sushi-1": { id: "sushi-1", name: "Sticks'n'Sushi", kind: "Sushi restaurant", openNow: true },
  },
});

describe("Place Search with Claude seeing the results", () => {
  it("gives Claude the Places found and sends its message with the Places as buttons, best match first", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(
      findsPlace({ place: "sushi near the LEGO store", near: "Prague" }),
      ordersPlaces(["sushi-1"], "Probably Sticks'n'Sushi, the Copenhagen chain 🍣"),
    );
    const bot = createTestBot({ ai, places: sushiPlaces });

    await bot.sendUpdate(
      textUpdate(
        "The sushi place near the LEGO store in Prague, a chain from Copenhagen",
        englishAnn,
      ),
    );

    expect(lastToolResult(ai.requests[1])).toContain(
      "1. Sushi Bar Nagoya — Václavské nám. — Sushi restaurant — rating 4.2 (id: sushi-2)\n2. Sticks'n'Sushi — Jungmannovo nám. — Sushi restaurant — rating 4.6 (id: sushi-1)",
    );
    expect(sentTexts(bot)).toEqual(["Probably Sticks'n'Sushi, the Copenhagen chain 🍣"]);
    expect(buttonTexts(bot)).toEqual(["Sticks'n'Sushi", "Sushi Bar Nagoya"]);
  });

  it("still writes its message when it reorders the list before writing anything", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(
      findsPlace({ place: "sushi near the LEGO store", near: "Prague" }),
      ordersPlaces(["sushi-1"]),
      says("Probably Sticks'n'Sushi 🍣"),
    );
    const bot = createTestBot({ ai, places: sushiPlaces });

    await bot.sendUpdate(textUpdate("Sushi near the LEGO store in Prague", englishAnn));

    expect(sentTexts(bot)).toEqual(["Probably Sticks'n'Sushi 🍣"]);
    expect(buttonTexts(bot)).toEqual(["Sticks'n'Sushi", "Sushi Bar Nagoya"]);
  });

  it("says when none of the Places found looks like the one described, still with the buttons", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(
      findsPlace({ place: "sushi near the LEGO store", near: "Prague" }),
      says("None of these looks like a Copenhagen chain 🤔 Can you tell me more?"),
    );
    const bot = createTestBot({ ai, places: sushiPlaces });

    await bot.sendUpdate(textUpdate("The sushi place near the LEGO store in Prague", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "None of these looks like a Copenhagen chain 🤔 Can you tell me more?",
    ]);
    expect(buttonTexts(bot)).toEqual(["Sushi Bar Nagoya", "Sticks'n'Sushi"]);
  });

  it("lets Claude help pick from the list it sent, during a Menu Session (the Sticks'n'Sushi conversation)", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(
      readsMenu(luchanoMenu),
      luchanoDescriptions,
      findsPlace({ place: "sushi near the LEGO store", near: "Prague" }),
      says("Here's what I found 👇"),
      says("From what you said, it's probably Sticks'n'Sushi, the Copenhagen chain 🍣"),
    );
    const bot = createTestBot({ ai, places: sushiPlaces });
    await withLuchanoMenu(bot);

    await bot.sendUpdate(
      textUpdate("Sushi near the LEGO store in Prague, a chain from Copenhagen", englishAnn),
    );
    await bot.sendUpdate(textUpdate("I don't know their name, help me pick", englishAnn));

    const last = ai.requests.at(-1);
    expect(conversationIn(last).slice(-3)).toEqual([
      "assistant: Here's what I found 👇",
      "assistant: [Place list] 1. Sushi Bar Nagoya — Václavské nám. — Sushi restaurant (id: sushi-2)\n2. Sticks'n'Sushi — Jungmannovo nám. — Sushi restaurant (id: sushi-1)",
      "user: I don't know their name, help me pick",
    ]);
    expect(stateIn(last)).toContain(
      "2. Sticks'n'Sushi — Jungmannovo nám. — Sushi restaurant (id: sushi-1)",
    );
    expect(stateIn(last)).toContain("Current Menu: Luchano");
  });
});

async function afterSushiList(...script: Parameters<typeof scriptedAi>) {
  await givenAnnsFoodProfile();
  const ai = scriptedAi(
    findsPlace({ place: "sushi near the LEGO store", near: "Prague" }),
    says("Here's what I found 👇"),
    ...script,
  );
  const bot = createTestBot({ ai, places: sushiPlaces });
  await bot.sendUpdate(textUpdate("Sushi near the LEGO store in Prague", englishAnn));
  bot.calls.length = 0;
  return { ai, bot };
}

describe("Picking a Place by words", () => {
  it("shows the same Place Card as tapping the Place, and remembers it the same way", async () => {
    const { ai, bot } = await afterSushiList(picksPlace("sushi-1"), says("It's open now 👍"));

    await bot.sendUpdate(textUpdate("the second one", englishAnn));
    await bot.sendUpdate(textUpdate("is it open now?", englishAnn));

    expect(sentTexts(bot)[0]).toMatch(/^📍 <b>Sticks'n'Sushi<\/b>/);
    expect(buttonsOf(bot.calls.find((call) => call.method === "sendMessage"))).toEqual([
      expect.objectContaining({ callback_data: "find-menu:sushi-1" }),
      expect.objectContaining({ callback_data: "named-places" }),
    ]);
    expect(conversationIn(ai.requests.at(-1)).slice(-3)).toEqual([
      "user: the second one",
      expect.stringMatching(/^assistant: \[Place Card\] Sticks'n'Sushi\n.*\(id: sushi-1\)$/s),
      "user: is it open now?",
    ]);
    expect(stateIn(ai.requests.at(-1))).toContain("Current Place: Sticks'n'Sushi (id: sushi-1)");
  });

  it("refuses a Place that isn't in a recent list, so Claude asks instead", async () => {
    const { ai, bot } = await afterSushiList(
      picksPlace("somewhere-else"),
      says("I don't have a list to pick from. Which place do you mean?"),
    );

    await bot.sendUpdate(textUpdate("the third one", englishAnn));

    expect(lastToolResult(ai.requests.at(-1))).toContain("isn't in a Place list");
    expect(sentTexts(bot)).toEqual(["I don't have a list to pick from. Which place do you mean?"]);
  });

  it("doesn't pick from a list shown more than 3 hours ago", async () => {
    const { ai, bot } = await afterSushiList(
      picksPlace("sushi-1"),
      says("That list is old. Which place do you mean?"),
    );
    await testDatabase().execute(
      sql`update conversation_entries set created_at = now() - interval '4 hours'`,
    );

    await bot.sendUpdate(textUpdate("the second one", englishAnn));

    expect(stateIn(ai.requests.at(-2))).toContain("Last Place list: none in the last 3 hours");
    expect(sentTexts(bot)).toEqual(["That list is old. Which place do you mean?"]);
  });
});

describe("Going back to an earlier Menu", () => {
  const luchanoUrl = "https://luchano.example.com/menu";
  const oasisMenu = {
    place: { name: "Oasis Prague", kind: "restaurant", cuisine: "Middle Eastern" },
    categories: [
      { name: "Shawarma", part: "food", items: [{ name: "Shawarma", price: "190 CZK" }] },
    ],
  };

  async function luchanoThenOasis(...script: Parameters<typeof scriptedAi>) {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(
      menuLinkOf(luchanoUrl),
      readsMenu(luchanoMenu),
      luchanoDescriptions,
      readsMenu(oasisMenu),
      describesItems([]),
      ...script,
    );
    const bot = createTestBot({
      ai,
      pages: {
        [luchanoUrl]: "<html><body><h1>Luchano</h1><p>Minestrone 120 CZK</p></body></html>",
      },
    });
    await bot.sendUpdate(textUpdate(luchanoUrl, englishAnn));
    await bot.settle();
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "oasis-menu" }));
    await bot.settle();
    return { ai, bot };
  }

  it("answers from a Menu earlier the same day without reading it again, and makes it current", async () => {
    const { ai, bot } = await luchanoThenOasis(
      opensEarlierMenu("Luchano"),
      says("The soup was Minestrone 🍲"),
      says("Chianti 🍷"),
    );
    const fetchedBefore = bot.fetchedPages.length;

    await bot.sendUpdate(textUpdate("What was the soup at Luchano?", englishAnn));
    await bot.sendUpdate(textUpdate("And the wine?", englishAnn));

    expect(lastToolResult(ai.requests.at(-2))).toContain("Minestrone");
    expect(bot.fetchedPages).toHaveLength(fetchedBefore);
    expect(sentTexts(bot).slice(-2)).toEqual(["The soup was Minestrone 🍲", "Chianti 🍷"]);
    expect(stateIn(ai.requests.at(-1))).toContain("Current Menu: Luchano");
    expect(ai.requests.at(-1)?.context).toContain("Chianti");
  });

  it("reads a Menu from more than 24 hours ago fresh from its saved link", async () => {
    const { ai, bot } = await luchanoThenOasis(
      opensEarlierMenu("Luchano"),
      readsMenu(luchanoMenu),
      says("The soup was Minestrone 🍲"),
    );
    await testDatabase().execute(
      sql`update menu_sessions set created_at = now() - interval '25 hours'`,
    );
    const fetchedBefore = bot.fetchedPages.length;

    await bot.sendUpdate(textUpdate("What was the soup at Luchano?", englishAnn));

    expect(bot.fetchedPages.slice(fetchedBefore)).toContain(luchanoUrl);
    expect(lastToolResult(ai.requests.at(-1))).toContain("Minestrone");
    expect(sentTexts(bot).at(-1)).toBe("The soup was Minestrone 🍲");
  });

  it("says so when there's no earlier Menu from that Place", async () => {
    const { ai, bot } = await luchanoThenOasis(
      opensEarlierMenu("Lokál"),
      says("I haven't seen Lokál's menu yet. Send it to me?"),
    );

    await bot.sendUpdate(textUpdate("What was the soup at Lokál?", englishAnn));

    expect(lastToolResult(ai.requests.at(-1))).toContain('no earlier Menu from "Lokál"');
    expect(stateIn(ai.requests.at(-1))).toContain("Current Menu: Oasis Prague");
  });
});

describe("/reset", () => {
  it("deletes the Food Profile, the Conversation and the Menu Sessions", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(readsMenu(luchanoMenu), luchanoDescriptions);
    const bot = createTestBot({ ai });
    await withLuchanoMenu(bot);

    await bot.sendUpdate(buttonTapUpdate("reset:confirm", englishAnn));

    const sessions = await testDatabase().execute(sql`select id from menu_sessions`);
    const entries = await testDatabase().execute(sql`select content from conversation_entries`);
    expect(sessions).toHaveLength(0);
    expect(entries.map((entry) => entry.content)).toEqual([
      "/reset",
      expect.stringMatching(/Let's start with what you eat/),
    ]);
  });
});

async function chatted(
  exchanges: number,
  lastReply: Parameters<typeof scriptedAi>[number],
  ...script: Parameters<typeof scriptedAi>
) {
  await givenAnnsFoodProfile();
  const replies = Array.from({ length: exchanges - 1 }, (_, index) => says(`Answer ${index}`));
  const ai = scriptedAi(...replies, lastReply, ...script);
  const bot = createTestBot({ ai });
  for (let index = 0; index < exchanges; index++) {
    await bot.sendUpdate(textUpdate(`Question ${index}`, englishAnn));
  }
  await bot.settle();
  return { ai, bot };
}

describe("Long Conversations", () => {
  it("summarizes the older part once a request goes over 10k tokens, keeping the last 30 messages word for word", async () => {
    const { ai, bot } = await chatted(
      20,
      costing(says("Answer 19"), { inputTokens: 200, cacheReadTokens: 9500, outputTokens: 400 }),
      compacts("Ann asked 5 questions about food."),
      says("Answer 20"),
    );

    expect(ai.compactions).toHaveLength(1);
    const summarized = conversationIn(ai.compactions[0]?.request);
    expect(summarized[0]).toBe("user: Question 0");
    expect(summarized.at(-1)).toBe("assistant: Answer 4");
    expect(summarized).toHaveLength(10);

    await bot.sendUpdate(textUpdate("Question 20", englishAnn));

    const next = conversationIn(ai.requests.at(-1));
    expect(next[0]).toBe("assistant: [summary] Ann asked 5 questions about food.");
    expect(next[1]).toBe("user: Question 5");
    expect(next.at(-1)).toBe("user: Question 20");
    expect(next).toHaveLength(32);
  });

  it("asks the summary to keep Places, Menus and likes, and never coordinates or menu items", async () => {
    const { ai } = await chatted(
      20,
      costing(says("Answer 19"), { cacheReadTokens: 11_000 }),
      compacts("Summary"),
    );

    const instructions = ai.compactions[0]?.instructions ?? "";
    expect(instructions).toContain("every Place discussed (its name and its id)");
    expect(instructions).toContain("Never include coordinates");
    expect(instructions).toContain("never list menu items");
    expect(instructions).toContain("Don't call any tool");
  });

  it("doesn't summarize while the requests stay small", async () => {
    const { ai } = await chatted(20, costing(says("Answer 19"), { inputTokens: 3000 }));

    expect(ai.compactions).toHaveLength(0);
  });

  it("keeps the Conversation as it is when no summary comes back, and tries again after the next reply", async () => {
    const { ai, bot } = await chatted(
      20,
      costing(says("Answer 19"), { cacheReadTokens: 11_000 }),
      writesNoSummary(),
      costing(says("Answer 20"), { cacheReadTokens: 11_000 }),
      new Error("overloaded"),
      says("Answer 21"),
    );

    await bot.sendUpdate(textUpdate("Question 20", englishAnn));
    await bot.settle();
    await bot.sendUpdate(textUpdate("Question 21", englishAnn));

    expect(ai.compactions).toHaveLength(2);
    expect(sentTexts(bot).slice(-2)).toEqual(["Answer 20", "Answer 21"]);
    const next = conversationIn(ai.requests.at(-1));
    expect(next[0]).toBe("user: Question 0");
    expect(next).toHaveLength(43);
  });

  it("sends the newest summary first when summarizing again", async () => {
    const { ai, bot } = await chatted(
      20,
      costing(says("Answer 19"), { cacheReadTokens: 11_000 }),
      compacts("First summary"),
      ...Array.from({ length: 9 }, (_, index) => says(`Later ${index}`)),
      costing(says("Later 9"), { cacheReadTokens: 11_000 }),
      compacts("Second summary"),
    );

    for (let index = 0; index < 10; index++) {
      await bot.sendUpdate(textUpdate(`More ${index}`, englishAnn));
    }
    await bot.settle();

    expect(ai.compactions).toHaveLength(2);
    expect(conversationIn(ai.compactions[1]?.request)[0]).toBe(
      "assistant: [summary] First summary",
    );
  });
});
