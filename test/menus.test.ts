import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { type FoodProfileChanges, updateFoodProfile } from "../src/food-profile-store.js";
import { findActiveMenuSession } from "../src/menu-sessions.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import {
  conversationIn,
  describesItems,
  describesMenu,
  menuLink,
  menuUnreadable,
  menuWish,
  readsMenu,
  recommends,
  saveProfile,
  says,
  scriptedAi,
  stateIn,
} from "./fake-ai.js";
import { hears } from "./fake-transcriber.js";
import {
  ann,
  buttonsOf,
  buttonTapUpdate,
  commandUpdate,
  createTestBot,
  documentUpdate,
  photoUpdate,
  sentTexts,
  textUpdate,
  voiceUpdate,
} from "./harness.js";

const englishAnn = { ...ann, language_code: "en" };

const completeProfile: FoodProfileChanges = {
  diet: "omnivore",
  allergies: [],
  avoid: ["mushrooms"],
  favoriteFoods: ["sushi"],
  spiceLevel: "medium",
  drinks: { alcohol: true, preferences: "craft beer" },
  adventurousness: "balanced",
};

const oasisMenu = {
  place: { name: "Oasis Prague", kind: "restaurant", cuisine: "Middle Eastern" },
  categories: [
    {
      name: "Shawarma",
      part: "food",
      items: [
        {
          name: "Original Shawarma",
          price: "190 CZK",
          details: "Meat, dressing, pickles in a tortilla",
          suits: true,
        },
        { name: "Shawarma with Fries", price: "230 CZK" },
        { name: "Mega Shawarma", price: "280 CZK", special: true, avoided: ["mushrooms"] },
      ],
    },
    {
      name: "Grill",
      part: "food",
      items: [{ name: "Shish Taouk Plate", price: "290 CZK", greatToTry: true }],
    },
    {
      name: "Drinks",
      part: "drinks",
      items: [
        { name: "Ayran", price: "60 CZK", suits: true },
        { name: "Pilsner Urquell", price: "70 CZK", alcoholic: true },
      ],
    },
    {
      name: "Desserts",
      part: "sweets",
      items: [
        {
          name: "Baklava",
          price: "90 CZK",
          details: "Filo, pistachios, syrup",
          allergens: ["tree nuts"],
          suits: true,
        },
      ],
    },
  ],
};

const oasisDescriptions = describesItems([
  { id: "i1", description: "A spiced meat wrap", note: "Grilled and juicy, like you like it" },
  { id: "i7", description: "Layered pastry with pistachios" },
]);

const oasisSummary = [
  "📍 Restaurant: <b>Oasis Prague</b> · Middle Eastern",
  "",
  "On the menu:",
  "• 4 dishes (1 suits you)",
  "• 1 non-alcoholic · 1 alcoholic drink (1 suits you)",
  "• 1 dessert",
  "💰 Dishes: 190–290 CZK",
  "⚠️ 1 item may contain your allergens: tree nuts",
  "",
  "<i>Tap a button, or just tell me what you'd like.</i>",
].join("\n");

async function annsUserId() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  return user.id;
}

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  await updateFoodProfile(testDatabase(), await annsUserId(), changes);
}

function lastMessage(bot: ReturnType<typeof createTestBot>) {
  return bot.calls.filter((call) => call.method === "sendMessage").at(-1);
}

function buttonData(bot: ReturnType<typeof createTestBot>) {
  return buttonsOf(lastMessage(bot)).map((button) => [button.text, button.callback_data]);
}

async function botWithOasisMenu(...script: Parameters<typeof scriptedAi>) {
  const ai = scriptedAi(readsMenu(oasisMenu), oasisDescriptions, ...script);
  const bot = createTestBot({ ai, transcriber: hears({ "voice-file": "Something to drink?" }) });
  await bot.sendUpdate(photoUpdate(englishAnn));
  await bot.settle();
  const session = await findActiveMenuSession(testDatabase(), await annsUserId());
  return { ai, bot, sessionId: session?.id };
}

async function botWithMenu(
  menu: Record<string, unknown>,
  ...script: Parameters<typeof scriptedAi>
) {
  const bot = createTestBot({ ai: scriptedAi(readsMenu(menu), ...script) });
  await bot.sendUpdate(photoUpdate(englishAnn));
  await bot.settle();
  const session = await findActiveMenuSession(testDatabase(), await annsUserId());
  return { bot, sessionId: session?.id };
}

describe("Menu → summary", () => {
  it("answers a menu photo with a short summary of the place and its menu", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot, sessionId } = await botWithOasisMenu();

    expect(sentTexts(bot)).toEqual([oasisSummary]);
    expect(ai.requests[0]?.messages[0]?.content).toContainEqual({
      type: "image",
      mediaType: "image/jpeg",
      data: Buffer.from("file:photo-file").toString("base64"),
    });
    expect(ai.requests[0]?.tools.map((tool) => tool.name)).toEqual([
      "read_menu",
      "menu_unreadable",
    ]);
    expect(ai.requests[0]?.system).toContain('"favoriteFoods": [\n    "sushi"\n  ]');
    expect(buttonData(bot)).toEqual([
      ["📋 Show full menu", `menu:fullMenu:${sessionId}:1`],
      ["✨ What suits me", `menu:recommendation:${sessionId}:1`],
    ]);
  });

  it("counts only non-alcoholic drinks for a User who doesn't drink", async () => {
    await givenAnnsFoodProfile({
      ...completeProfile,
      drinks: { alcohol: false, preferences: "tea" },
    });
    const { bot } = await botWithOasisMenu();

    expect(sentTexts(bot)[0]).toContain("• 1 non-alcoholic drink (1 suits you)\n");
  });

  it("never counts an item with the User's allergens as suiting them", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await botWithOasisMenu();

    expect(sentTexts(bot)[0]).toContain("• 1 dessert\n");
  });

  it("collects an album into one Menu Session and reads all its photos at once", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(readsMenu(oasisMenu), oasisDescriptions);
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-1", mediaGroupId: "album" }));
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-2", mediaGroupId: "album" }));
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-3", mediaGroupId: "album" }));
    await bot.settle();

    expect(sentTexts(bot)).toEqual([oasisSummary]);
    const content = ai.requests[0]?.messages[0]?.content;
    const images = (Array.isArray(content) ? content : [])
      .filter((part) => part.type === "image")
      .map((image) => Buffer.from(image.type === "image" ? image.data : "", "base64").toString());
    expect(images).toEqual(["file:page-1", "file:page-2", "file:page-3"]);
  });

  it("reads every tab of a menu site and lets the AI sort and judge its items", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const link = "https://menu.example.com/en/section:food";
    const sections = [
      { _id: "s1", hurl: "section:food", name: "FOOD" },
      { _id: "s2", hurl: "section:drinks", name: "DRINKS" },
      { _id: "s3", hurl: "section:wine", name: "WINE" },
    ];
    const tabPage = (category: { id: string; name: string }, dish: string, price: number) =>
      `<title>Thai Corner</title><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
        {
          place: { currency: "THB" },
          sections,
          categories: [category],
          menu: [{ name: dish, price, category: category.id, available: true }],
        },
      )}</script>`;
    const ai = scriptedAi(
      menuLink(link),
      describesMenu({
        place: { name: "Thai Corner", kind: "restaurant", cuisine: "Thai" },
        priceDivisor: 100,
        currencyLabel: "฿",
        categories: [
          { id: "c1", name: "Mains", part: "food" },
          { id: "c2", name: "Tea", part: "drinks" },
        ],
        suits: ["i1"],
      }),
      describesItems([]),
    );
    const bot = createTestBot({
      ai,
      pages: {
        [link]: tabPage({ id: "c1", name: "MAINS" }, "Pad thai", 12_000),
        "https://menu.example.com/en/section:drinks": tabPage(
          { id: "c2", name: "TEA" },
          "Thai iced tea",
          3000,
        ),
      },
    });

    await bot.sendUpdate(textUpdate(link, englishAnn));
    await bot.settle();

    expect(bot.fetchedPages.toSorted()).toEqual([
      "https://menu.example.com/en/section:drinks",
      link,
      "https://menu.example.com/en/section:wine",
    ]);
    expect(ai.requests[1]?.messages[0]?.content).toContain(
      [
        "Categories (id | tab › category), each followed by its items (id | name | raw price | details):",
        "c1 | FOOD › MAINS",
        "  i1 | Pad thai | 12000",
        "c2 | DRINKS › TEA",
        "  i2 | Thai iced tea | 3000",
      ].join("\n"),
    );
    expect(sentTexts(bot)).toEqual([
      [
        "📍 Restaurant: <b>Thai Corner</b> · Thai",
        "",
        "⚠️ I couldn't open these parts of the menu: WINE.",
        "",
        "On the menu:",
        "• 1 dish (1 suits you)",
        "• 1 drink",
        "💰 Dishes: 120 ฿",
        "",
        "<i>Tap a button, or just tell me what you'd like.</i>",
      ].join("\n"),
    ]);
  });

  it("keeps every size's price of an item and still sums up the price range", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot } = await botWithMenu(
      {
        place: { name: "Sticks'n'Sushi" },
        categories: [
          {
            name: "Nigiri",
            part: "food",
            items: [
              { name: "Shake Yaki", price: "80 Kč / 2 pcs 155 Kč" },
              { name: "Shake New York", price: "80 Kč / 2 pcs 155 Kč" },
              { name: "Wagyu Aburi", price: "295 Kč" },
            ],
          },
        ],
      },
      describesItems([]),
    );

    expect(sentTexts(bot)[0]).toContain("\n💰 Dishes: 80–295 Kč\n");
  });

  it("reads ChoiceQR prices in minor units, minding typos, and hides prices of zero", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const link = "https://cafe.choiceqr.com/menu/section:menu/breakfasts";
    const page = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      place: { currency: "UAH" },
      categories: [{ _id: "c1", name: "Сніданки" }],
      menu: [
        { name: "Омлет", price: 24_500, category: "c1" },
        { name: "Сніданкова база", price: 0, category: "c1" },
        { name: "Лимонад манго", price: 105, category: "c1" },
      ],
    })}</script>`;
    const ai = scriptedAi(
      menuLink(link),
      describesMenu({
        place: {},
        priceDivisor: 1,
        currencyLabel: "₴",
        categories: [{ id: "c1", name: "Сніданки", part: "food" }],
        suits: [],
      }),
      describesItems([]),
    );
    const bot = createTestBot({ ai, pages: { [link]: page } });
    await bot.sendUpdate(textUpdate(link, englishAnn));
    await bot.settle();
    const session = await findActiveMenuSession(testDatabase(), await annsUserId());

    await bot.sendUpdate(buttonTapUpdate(`menu:fullMenu:${session?.id}:1`, englishAnn));

    expect(sentTexts(bot)[0]).toContain("💰 Dishes: 105–245 ₴");
    expect(sentTexts(bot).at(-1)).toMatch(
      /<b>Омлет<\/b> · 245 ₴\n\n<b>Сніданкова база<\/b>\n\n<b>Лимонад манго<\/b> · 105 ₴$/,
    );
  });

  it("fetches a tab linked from several other tabs only once", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const link = "https://menu.example.com/en/section:food/mains";
    const sections = [
      { _id: "s1", hurl: "section:food", name: "FOOD" },
      { _id: "s2", hurl: "section:drinks", name: "DRINKS" },
      { _id: "s3", hurl: "section:wine", name: "WINE" },
    ];
    const page = (dish: string) =>
      `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        sections,
        categories: [
          { _id: "c1", hurl: "mains", name: "MAINS" },
          { _id: "c2", hurl: "sides", name: "SIDES" },
        ],
        menu: [{ name: dish, price: 100, category: "c1" }],
      })}</script>`;
    const ai = scriptedAi(
      menuLink(link),
      describesMenu({ place: {}, priceDivisor: 1, categories: [], suits: [] }),
      describesItems([]),
    );
    const bot = createTestBot({
      ai,
      pages: {
        [link]: page("Pad thai"),
        "https://menu.example.com/en/section:drinks": page("Thai iced tea"),
        "https://menu.example.com/en/section:wine": page("Riesling"),
      },
    });

    await bot.sendUpdate(textUpdate(link, englishAnn));
    await bot.settle();

    expect(
      bot.fetchedPages.filter((url) => url === "https://menu.example.com/en/section:food"),
    ).toHaveLength(1);
  });

  it("asks for a photo when the AI can't read the menu link", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(menuLink("https://example.com/menu"), menuUnreadable());
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("https://example.com/menu", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "😕 I couldn't open that link. Please send me a photo or a screenshot of the menu 📸",
    ]);
  });

  it("tells the User something went wrong when the AI fails", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ ai: scriptedAi(new Error("Claude is down")) });

    await bot.sendUpdate(photoUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("something went wrong")]);
  });

  it("closes the previous Menu Session when a new Menu arrives", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(
      readsMenu(oasisMenu),
      oasisDescriptions,
      readsMenu(oasisMenu),
      oasisDescriptions,
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "first-menu" }));
    await bot.settle();
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "second-menu" }));
    await bot.settle();

    const sessions = await testDatabase().query.menuSessions.findMany({
      orderBy: (session, { asc }) => asc(session.id),
    });
    expect(sessions.map((session) => [session.fileIds[0], session.status])).toEqual([
      ["first-menu", "closed"],
      ["second-menu", "active"],
    ]);
  });

  it("calls documents unsupported, PDFs included", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(documentUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/can't read that/)]);
  });
});

function longCategory(name: string) {
  return {
    name,
    part: "food",
    items: Array.from({ length: 12 }, (_, index) => ({
      name: `${name} dish ${index + 1}`,
      price: "100 Kč",
      details: "A long description of the dish ".repeat(4),
    })),
  };
}

describe("Full menu", () => {
  it("shows every item with its description and only the notes worth having", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot, sessionId } = await botWithOasisMenu();

    await bot.sendUpdate(buttonTapUpdate(`menu:fullMenu:${sessionId}:1`, englishAnn));

    expect(ai.requests[1]?.messages[0]?.content).toContain(
      "i1 | Shawarma | Original Shawarma | 190 CZK | Meat, dressing, pickles in a tortilla | suits",
    );
    expect(sentTexts(bot).at(-1)).toBe(
      [
        "📋 <b>Full menu</b>",
        "",
        "<b>🍽 FOOD</b>",
        "",
        "<b><u>Shawarma</u></b>",
        "<b>Original Shawarma</b> · 190 CZK",
        "<blockquote>A spiced meat wrap",
        "👍 Grilled and juicy, like you like it</blockquote>",
        "",
        "<b>Shawarma with Fries</b> · 230 CZK",
        "",
        "<b>Mega Shawarma</b> · 280 CZK",
        "<blockquote>🚫 Has what you don't eat: mushrooms",
        "⭐ House special</blockquote>",
        "",
        "<b><u>Grill</u></b>",
        "<b>Shish Taouk Plate</b> · 290 CZK",
        "<blockquote>🎲 Worth trying</blockquote>",
        "",
        "<b>🍹 DRINKS</b>",
        "",
        "<b><u>Drinks</u></b>",
        "<b>Ayran</b> · 60 CZK",
        "<blockquote>👍 Suits your taste</blockquote>",
        "",
        "<b>Pilsner Urquell</b> · 70 CZK",
        "",
        "<b>🍰 SWEETS</b>",
        "",
        "<b><u>Desserts</u></b>",
        "<b>Baklava</b> · 90 CZK",
        "<blockquote>Layered pastry with pistachios",
        "⚠️ May contain: tree nuts</blockquote>",
      ].join("\n"),
    );
    expect(buttonData(bot)).toEqual([["✨ What suits me", `menu:recommendation:${sessionId}:1`]]);
    expect(bot.calls.map((call) => call.method)).toContain("editMessageReplyMarkup");
    expect(ai.requests).toHaveLength(2);
  });

  it("splits a long menu into pages between categories", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot, sessionId } = await botWithMenu(
      { place: {}, categories: ["Starters", "Soups", "Mains", "Grill"].map(longCategory) },
      describesItems([]),
    );

    const pages: string[] = [];
    let next: string | undefined = `menu:fullMenu:${sessionId}:1`;
    while (next) {
      await bot.sendUpdate(buttonTapUpdate(next, englishAnn));
      pages.push(String(sentTexts(bot).at(-1)));
      next = buttonData(bot).find(([text]) => text?.startsWith("📋 Page"))?.[1];
    }

    expect(pages.length).toBeGreaterThan(1);
    for (const [index, page] of pages.entries()) {
      expect(page.startsWith(`📋 <b>Full menu</b> · ${index + 1}/${pages.length}\n\n<b>`)).toBe(
        true,
      );
      expect(page.length).toBeLessThanOrEqual(3800);
    }
    const names = [...pages.join("").matchAll(/<b>(\w+ dish \d+)<\/b>/g)].map((match) => match[1]);
    expect(names).toHaveLength(48);
    expect(new Set(names).size).toBe(48);
    expect(pages.slice(1).every((page) => /^.+\n\n<b><u>/.test(page))).toBe(true);
    expect(buttonData(bot)).toEqual([["✨ What suits me", `menu:recommendation:${sessionId}:1`]]);
  });

  it("prepares the menu when its button is tapped before it's ready", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot, sessionId } = await botWithMenu(
      oasisMenu,
      new Error("Claude is busy"),
      oasisDescriptions,
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:fullMenu:${sessionId}:1`, englishAnn));

    expect(sentTexts(bot).slice(1)).toEqual([
      "⏳ Preparing the menu, a few more seconds…",
      expect.stringContaining("A spiced meat wrap"),
    ]);
  });
});

describe("What suits me", () => {
  it("lists what suits the User by part, then what's great to try", async () => {
    await givenAnnsFoodProfile({ ...completeProfile, allergies: ["tree nuts"] });
    const { bot, sessionId } = await botWithOasisMenu();

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));

    expect(sentTexts(bot).at(-1)).toBe(
      [
        "✨ <b>What suits you</b>",
        "",
        "<b>🍽 FOOD</b>",
        "",
        "<b>Original Shawarma</b> · 190 CZK",
        "<blockquote>A spiced meat wrap",
        "👍 Grilled and juicy, like you like it</blockquote>",
        "",
        "<b>🍹 DRINKS</b>",
        "",
        "<b>Ayran</b> · 60 CZK",
        "<blockquote>👍 Suits your taste</blockquote>",
        "",
        "<b>🎲 GREAT TO TRY</b>",
        "",
        "<b>Shish Taouk Plate</b> · 290 CZK",
        "<blockquote>🎲 Worth trying</blockquote>",
        "",
        "<i>⚠️ You have allergies: please confirm the ingredients with the staff before you order.</i>",
      ].join("\n"),
    );
    expect(buttonData(bot)).toEqual([["📋 Show full menu", `menu:fullMenu:${sessionId}:1`]]);
  });

  it("reads the menu again when the Food Profile changed since it was read", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot, sessionId } = await botWithOasisMenu(
      readsMenu({
        place: {},
        categories: [{ name: "Grill", part: "food", items: [{ name: "Halloumi", suits: true }] }],
      }),
      describesItems([]),
    );
    await givenAnnsFoodProfile({ diet: "vegetarian" });

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));

    expect(ai.requests[2]?.system).toContain('"diet": "vegetarian"');
    expect(sentTexts(bot).slice(1)).toEqual([
      "⏳ Your Food Profile changed since you sent this menu, so I'm reading it again…",
      expect.stringContaining("<b>Halloumi</b>"),
    ]);
    expect(sentTexts(bot).at(-1)).not.toContain("Original Shawarma");
  });

  it("never lists an alcoholic drink for a User who doesn't drink", async () => {
    await givenAnnsFoodProfile({
      ...completeProfile,
      drinks: { alcohol: false, preferences: "tea" },
    });
    const { bot, sessionId } = await botWithMenu(
      {
        place: {},
        categories: [
          {
            name: "Drinks",
            part: "drinks",
            items: [
              { name: "Ayran", suits: true },
              { name: "IPA", alcoholic: true, suits: true },
              { name: "Mojito", alcoholic: true, greatToTry: true },
            ],
          },
        ],
      },
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));

    expect(sentTexts(bot).at(-1)).toContain("<b>Ayran</b>");
    expect(sentTexts(bot).at(-1)).not.toMatch(/IPA|Mojito|Great to try/i);
  });

  it("has nothing great to try for a User who sticks to favourites", async () => {
    await givenAnnsFoodProfile({ ...completeProfile, adventurousness: "stick_to_favorites" });
    const { bot, sessionId } = await botWithOasisMenu();

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));

    expect(sentTexts(bot).at(-1)).not.toContain("GREAT TO TRY");
  });

  it("marks avoided foods and keeps them out of what suits the User", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const mushroomMenu = {
      place: {},
      categories: [
        {
          name: "Soups",
          part: "food",
          items: [
            { name: "Kulajda", suits: true, avoided: ["mushrooms"] },
            { name: "Goulash", suits: true },
          ],
        },
      ],
    };
    const { bot, sessionId } = await botWithMenu(mushroomMenu, describesItems([]));

    await bot.sendUpdate(buttonTapUpdate(`menu:fullMenu:${sessionId}:1`, englishAnn));
    const fullMenu = sentTexts(bot).at(-1);
    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));

    expect(fullMenu).toContain(
      "<b>Kulajda</b>\n<blockquote>🚫 Has what you don't eat: mushrooms</blockquote>",
    );
    expect(sentTexts(bot).at(-1)).toContain("<b>Goulash</b>");
    expect(sentTexts(bot).at(-1)).not.toContain("Kulajda");
  });

  it("suggests an avoided food only as great to try, labelled, for a User who likes surprises", async () => {
    await givenAnnsFoodProfile({ ...completeProfile, adventurousness: "surprise_me" });
    const ai = scriptedAi(
      readsMenu({
        place: {},
        categories: [
          {
            name: "Starters",
            part: "food",
            items: [
              { name: "Cauliflower and mushrooms", greatToTry: true, avoided: ["mushrooms"] },
            ],
          },
        ],
      }),
      describesItems([{ id: "i1", note: "You usually skip mushrooms, but this one is worth it" }]),
    );
    const bot = createTestBot({ ai });
    await bot.sendUpdate(photoUpdate(englishAnn));
    await bot.settle();
    const session = await findActiveMenuSession(testDatabase(), await annsUserId());

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${session?.id}:1`, englishAnn));

    expect(ai.requests[1]?.messages[0]?.content).toContain(
      "great to try, has avoided food: mushrooms",
    );
    expect(sentTexts(bot).at(-1)).toContain(
      [
        "<b>Cauliflower and mushrooms</b>",
        "<blockquote>🚫 Has what you don't eat: mushrooms",
        "🎲 You usually skip mushrooms, but this one is worth it</blockquote>",
      ].join("\n"),
    );
  });

  it("says so honestly when nothing suits the User", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot, sessionId } = await botWithMenu(
      {
        place: {},
        categories: [{ name: "Soups", part: "food", items: [{ name: "Mushroom Soup" }] }],
      },
      describesItems([]),
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));

    expect(sentTexts(bot).at(-1)).toContain("Nothing on this menu really matches");
  });

  it("escapes what the AI writes, so its text can't break the message", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot, sessionId } = await botWithMenu(
      {
        place: {},
        categories: [
          { name: "Mains", part: "food", items: [{ name: "Fish & <chips>", suits: true }] },
        ],
      },
      describesItems([{ id: "i1", description: "Fried <b>cod</b>" }]),
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));

    expect(sentTexts(bot).at(-1)).toContain(
      "<b>Fish &amp; &lt;chips&gt;</b>\n<blockquote>Fried &lt;b&gt;cod&lt;/b&gt;\n👍 Suits your taste</blockquote>",
    );
  });

  it("says the menu is gone when its button belongs to no menu of the User", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot();

    await bot.sendUpdate(buttonTapUpdate("menu:recommendation:999:1", englishAnn));
    await bot.sendUpdate(buttonTapUpdate("menu:recommend:999:food", englishAnn));

    expect(sentTexts(bot)).toEqual([
      expect.stringContaining("I don't have this menu anymore"),
      expect.stringContaining("I don't have this menu anymore"),
    ]);
  });
});

describe("A typed wish", () => {
  it("answers it with real items from the menu, in the same format", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      menuWish("something to drink"),
      recommends({
        picks: [
          { name: "ayran", why: "Cold and salty, great with grill" },
          { name: "Lemonade", why: "Not on the menu" },
          { name: "Mega Shawarma", why: "Has mushrooms" },
          { name: "Baklava", why: "Has nuts" },
        ],
        greatToTry: [{ name: "Pilsner Urquell", why: "A Czech classic" }],
      }),
    );

    await bot.sendUpdate(textUpdate("Something to drink?", englishAnn));

    expect(ai.requests[2]?.tools.map((tool) => tool.name)).toContain("recommend_from_menu");
    expect(stateIn(ai.requests[2])).toContain("Current Menu: Oasis Prague");
    expect(ai.requests[3]?.messages[0]?.content).toContain('The User says: "something to drink".');
    expect(ai.requests[3]?.messages[0]?.content).toContain(
      "- Baklava | 90 CZK | Filo, pistachios, syrup | (may contain: tree nuts)",
    );
    expect(sentTexts(bot).at(-1)).toBe(
      [
        "<b>Ayran</b> · 60 CZK",
        "<blockquote>💡 Cold and salty, great with grill</blockquote>",
        "",
        "<b>🎲 Great to try</b>",
        "",
        "<b>Pilsner Urquell</b> · 70 CZK",
        "<blockquote>🎲 A Czech classic</blockquote>",
      ].join("\n"),
    );
  });
});

describe("A spoken wish", () => {
  it("is answered like the same typed wish", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      menuWish("something to drink"),
      recommends({ picks: [{ name: "ayran", why: "Cold and salty, great with grill" }] }),
    );

    await bot.sendUpdate(voiceUpdate(englishAnn));

    expect(conversationIn(ai.requests[2]).at(-1)).toBe("user: Something to drink?");
    expect(sentTexts(bot).at(-1)).toBe(
      "<b>Ayran</b> · 60 CZK\n<blockquote>💡 Cold and salty, great with grill</blockquote>",
    );
  });
});

describe("Menu during Onboarding", () => {
  const { drinks: _drinks, ...almostCompleteProfile } = completeProfile;

  it("saves a Menu as pending and shows it once the Food Profile is complete", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(
      saveProfile({ drinks: { alcohol: true, preferences: "craft beer" } }),
      says("Thanks!"),
      readsMenu(oasisMenu),
      oasisDescriptions,
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "early-menu" }));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/Got your menu![\s\S]*\n\n.*drink/)]);
    expect(ai.requests).toEqual([]);

    await bot.sendUpdate(textUpdate("Beer, craft please", englishAnn));
    await bot.settle();

    expect(sentTexts(bot)).toEqual([
      expect.stringContaining("Got your menu!"),
      expect.stringContaining("Your Food Profile is ready!"),
      oasisSummary,
    ]);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      pending: false,
    });
  });

  it("saves a menu link the AI recognises as pending", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(menuLink("https://example.com/menu"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("https://example.com/menu", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("Got your menu!")]);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      source: "url",
      pending: true,
    });
  });

  it("doesn't answer a pending Menu while Onboarding goes on", async () => {
    const ai = scriptedAi(saveProfile({ diet: "vegan" }), says("Any allergies?"));
    const bot = createTestBot({ ai });
    await bot.sendUpdate(photoUpdate(englishAnn));

    await bot.sendUpdate(textUpdate("vegan", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("Got your menu!"), "Any allergies?"]);
  });
});

describe("Follow-ups in a Menu Session", () => {
  it("gives the AI the conversation about the Menu so far", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      says("A spiced meat wrap 🌯"),
      says("Ayran goes great with it"),
    );

    await bot.sendUpdate(textUpdate("What is shawarma?", englishAnn));
    await bot.sendUpdate(textUpdate("And what to drink with it?", englishAnn));

    expect(conversationIn(ai.requests[3])).toEqual([
      "user: [sent a menu photo]",
      expect.stringMatching(/^assistant: \[Menu Summary\] Restaurant: Oasis Prague/),
      "user: What is shawarma?",
      "assistant: A spiced meat wrap 🌯",
      "user: And what to drink with it?",
    ]);
    expect(sentTexts(bot).at(-1)).toBe("Ayran goes great with it");
  });

  it("makes a new Menu the current one without forgetting what came before", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      says("A spiced meat wrap 🌯"),
      readsMenu({ ...oasisMenu, place: { name: "Oasis Brno" } }),
      oasisDescriptions,
      says("Try the Ayran"),
    );

    await bot.sendUpdate(textUpdate("What is shawarma?", englishAnn));
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "second-menu" }));
    await bot.settle();
    await bot.sendUpdate(textUpdate("What to drink?", englishAnn));

    const last = ai.requests.at(-1);
    expect(conversationIn(last)).toContain("assistant: A spiced meat wrap 🌯");
    expect(stateIn(last)).toContain("Current Menu: Oasis Brno");
    expect(last?.context).toMatch(/^The current Menu, from Oasis Brno:/);
  });

  it("remembers a Recommendation, so the next follow-up can build on it", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      menuWish("something to drink"),
      recommends({ picks: [{ name: "Ayran", why: "Cold and salty" }] }),
      says("Ayran has no alcohol 🥛"),
    );

    await bot.sendUpdate(textUpdate("Something to drink?", englishAnn));
    await bot.sendUpdate(textUpdate("Is it alcoholic?", englishAnn));

    expect(conversationIn(ai.requests.at(-1)).slice(2)).toEqual([
      "user: Something to drink?",
      "assistant: [Recommendation] Ayran · 60 CZK\n💡 Cold and salty",
      "user: Is it alcoholic?",
    ]);
  });

  it("lets the AI answer questions about the Menu from its items", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(says("Filo pastry with pistachios and syrup 🍯"));

    await bot.sendUpdate(textUpdate("What's in the baklava?", englishAnn));

    expect(ai.requests[2]?.context).toContain(
      "- Baklava | 90 CZK | Filo, pistachios, syrup | (may contain: tree nuts)",
    );
    expect(sentTexts(bot).at(-1)).toBe("Filo pastry with pistachios and syrup 🍯");
  });

  it("saves a Food Profile change mid-Menu, confirms it, and /profile shows it", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      saveProfile({ allergies: ["shrimp"] }),
      says("✏️ <b>Allergies:</b> shrimp"),
    );

    await bot.sendUpdate(textUpdate("I'm allergic to shrimp now", englishAnn));
    await bot.sendUpdate(commandUpdate("profile", englishAnn));

    expect(ai.requests[2]?.tools.map((tool) => tool.name)).toContain("save_profile");
    expect(sentTexts(bot).at(-2)).toBe("✏️ <b>Allergies:</b> shrimp");
    expect(sentTexts(bot).at(-1)).toContain("shrimp");
  });

  it("remembers which page of What suits me it showed, but not the page's text", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot, sessionId } = await botWithOasisMenu(says("Ayran is the lightest 🥛"));

    await bot.sendUpdate(buttonTapUpdate(`menu:recommendation:${sessionId}:1`, englishAnn));
    await bot.sendUpdate(textUpdate("Something lighter?", englishAnn));

    expect(conversationIn(ai.requests.at(-1)).slice(2)).toEqual([
      "assistant: [Menu page shown] Oasis Prague: ✨ What suits you, page 1/1",
      "user: Something lighter?",
    ]);
  });

  it("warns the AI when the Menu's allergy marks predate a Food Profile change", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      saveProfile({ allergies: ["sesame"] }),
      says("✏️ <b>Allergies:</b> sesame"),
      says("Shawarma sauce often has tahini, so ask the staff"),
    );

    await bot.sendUpdate(textUpdate("I'm allergic to sesame now", englishAnn));
    await bot.sendUpdate(textUpdate("Is the shawarma ok for me?", englishAnn));

    expect(stateIn(ai.requests[2])).not.toContain("older Food Profile");
    expect(stateIn(ai.requests[4])).toContain(
      "The allergy and avoided-food marks of the current Menu were judged against an older Food Profile",
    );
  });
});

function solid(width: number, height: number) {
  return sharp({
    create: { width, height, channels: 3, background: { r: 240, g: 240, b: 240 } },
  })
    .png()
    .toBuffer();
}

describe("Menus shown as pictures on a website", () => {
  it("reads the menu from the page's big pictures when the page has no menu text", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const link = "https://trdelnik.example.com/menu/";
    const ai = scriptedAi(menuLink(link), readsMenu(oasisMenu), describesItems([]));
    const bot = createTestBot({
      ai,
      pages: {
        [link]: [
          "<html><head><title>Menu</title></head><body>",
          '<img src="/uploads/logo.png" width="120" height="120" alt="logo">',
          "<h1>Our selection. Freshly baked.</h1>",
          '<a class="gallery-item" href="/uploads/basic-scaled.png"><img src="/uploads/basic-300x300.png"></a>',
          '<a class="gallery-item" href="/uploads/nut-cream.png"><img src="/uploads/nut-cream-300x300.png"></a>',
          "</body></html>",
        ].join(""),
        "https://trdelnik.example.com/uploads/logo.png": await solid(120, 120),
        "https://trdelnik.example.com/uploads/basic-scaled.png": await solid(2560, 2560),
        "https://trdelnik.example.com/uploads/nut-cream.png": await solid(1000, 1400),
      },
    });

    await bot.sendUpdate(textUpdate(link, englishAnn));
    await bot.settle();

    expect(bot.fetchedPages).not.toContain(
      "https://trdelnik.example.com/uploads/basic-300x300.png",
    );
    const reading = ai.requests[1]?.messages[0]?.content;
    const images = Array.isArray(reading)
      ? reading.flatMap((part) => (part.type === "image" ? [part] : []))
      : [];
    const sizes = await Promise.all(
      images.map(async (image) => {
        const { width, height } = await sharp(Buffer.from(image.data, "base64")).metadata();
        return [image.mediaType, width, height];
      }),
    );
    expect(sizes).toEqual([
      ["image/jpeg", 1568, 1568],
      ["image/jpeg", 1000, 1400],
    ]);
    expect(sentTexts(bot).at(-1)).toContain("On the menu:");
  });
});
