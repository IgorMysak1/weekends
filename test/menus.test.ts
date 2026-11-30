import { describe, expect, it } from "vitest";
import { type FoodProfileChanges, updateFoodProfile } from "../src/food-profile-store.js";
import { findActiveMenuSession } from "../src/menu-sessions.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import {
  describesMenu,
  menuLink,
  menuUnreadable,
  menuWish,
  readsMenu,
  recommends,
  saveProfile,
  says,
  scriptedAi,
} from "./fake-ai.js";
import {
  ann,
  buttonsOf,
  buttonTapUpdate,
  createTestBot,
  documentUpdate,
  photoUpdate,
  sentTexts,
  textUpdate,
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
        },
        { name: "Shawarma with Fries", price: "230 CZK" },
        { name: "Shawarma Menu", price: "260 CZK" },
        { name: "Mega Shawarma", price: "280 CZK" },
      ],
    },
    { name: "Grill", part: "food", items: [{ name: "Shish Taouk Plate", price: "290 CZK" }] },
    { name: "Drinks", part: "drinks", items: [{ name: "Ayran", price: "60 CZK" }] },
  ],
};

const overviewHint =
  "<i>Tap a button for my picks, or just tell me what you're in the mood for.</i>";

const oasisFoodOverview = [
  "📍 You're at <b>Oasis Prague</b>",
  "Restaurant · Middle Eastern",
  "",
  "<b>🍽 Food</b> · 5 items",
  "<blockquote expandable><b>Shawarma</b> · 4",
  "• Original Shawarma · 190 CZK",
  "• Shawarma with Fries · 230 CZK",
  "• Shawarma Menu · 260 CZK",
  "  …and 1 more",
  "",
  "<b>Grill</b> · 1",
  "• Shish Taouk Plate · 290 CZK</blockquote>",
  "",
  overviewHint,
].join("\n");

async function annsUserId() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  return user.id;
}

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  await updateFoodProfile(testDatabase(), await annsUserId(), changes);
}

function buttonData(bot: ReturnType<typeof createTestBot>) {
  const last = bot.calls.filter((call) => call.method === "sendMessage").at(-1);
  return buttonsOf(last).map((button) => [button.text, button.callback_data]);
}

describe("Menu → overview", () => {
  it("answers a menu photo with the place and the food on its menu, collapsed", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(readsMenu(oasisMenu));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "menu-photo" }));

    expect(sentTexts(bot)).toEqual([oasisFoodOverview]);
    expect(ai.requests[0]?.messages[0]?.content).toContainEqual({
      type: "image",
      mediaType: "image/jpeg",
      data: Buffer.from("file:menu-photo").toString("base64"),
    });
    expect(ai.requests[0]?.tools.map((tool) => tool.name)).toEqual([
      "read_menu",
      "menu_unreadable",
    ]);
    const session = await findActiveMenuSession(testDatabase(), await annsUserId());
    expect(buttonData(bot)).toEqual([
      ["🍽 Recommend food", `menu:recommend:${session?.id}:food`],
      ["🍹 Recommend drinks", `menu:recommend:${session?.id}:drinks`],
      ["📋 Show drinks", `menu:show:${session?.id}:drinks`],
    ]);
  });

  it("shows another part of the menu from its button, without asking the AI again", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(readsMenu(oasisMenu));
    const bot = createTestBot({ ai });
    await bot.sendUpdate(photoUpdate(englishAnn));
    const session = await findActiveMenuSession(testDatabase(), await annsUserId());

    await bot.sendUpdate(buttonTapUpdate(`menu:show:${session?.id}:drinks`, englishAnn));

    expect(ai.requests).toHaveLength(1);
    expect(sentTexts(bot).at(-1)).toBe(
      [
        "<b>🍹 Drinks</b> · 1 item",
        "<blockquote expandable><b>Drinks</b> · 1",
        "• Ayran · 60 CZK</blockquote>",
        "",
        overviewHint,
      ].join("\n"),
    );
    expect(buttonData(bot).map(([text]) => text)).toEqual([
      "🍽 Recommend food",
      "🍹 Recommend drinks",
      "📋 Show food",
    ]);
  });

  it("collects an album into one Menu Session and reads all its photos at once", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(readsMenu(oasisMenu));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-1", mediaGroupId: "album" }));
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-2", mediaGroupId: "album" }));
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-3", mediaGroupId: "album" }));
    await bot.settle();

    expect(sentTexts(bot)).toEqual([oasisFoodOverview]);
    const content = ai.requests[0]?.messages[0]?.content;
    const images = (Array.isArray(content) ? content : [])
      .filter((part) => part.type === "image")
      .map((image) => Buffer.from(image.type === "image" ? image.data : "", "base64").toString());
    expect(images).toEqual(["file:page-1", "file:page-2", "file:page-3"]);
  });

  it("reads every tab of a menu site and lets the AI only describe it", async () => {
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
      }),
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

    expect(bot.fetchedPages.toSorted()).toEqual([
      "https://menu.example.com/en/section:drinks",
      link,
      "https://menu.example.com/en/section:wine",
    ]);
    expect(ai.requests[1]?.messages[0]?.content).toEqual(
      [
        "The menu was read from a restaurant's website. Describe the place and sort every category into a part of the menu by calling describe_menu.",
        "",
        "Page title: Thai Corner",
        "Currency code: THB",
        "Categories (id | tab › category | number of items | a few items with their raw prices):",
        "c1 | FOOD › MAINS | 1 | Pad thai (12000)",
        "c2 | DRINKS › TEA | 1 | Thai iced tea (3000)",
      ].join("\n"),
    );
    expect(sentTexts(bot)).toEqual([
      [
        "📍 You're at <b>Thai Corner</b>",
        "Restaurant · Thai",
        "",
        "⚠️ I couldn't open these parts of the menu: WINE.",
        "",
        "<b>🍽 Food</b> · 1 item",
        "<blockquote expandable><b>Mains</b> · 1",
        "• Pad thai · 120 ฿</blockquote>",
        "",
        overviewHint,
      ].join("\n"),
    ]);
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
      describesMenu({ place: {}, priceDivisor: 1, categories: [] }),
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
    const ai = scriptedAi(readsMenu(oasisMenu), readsMenu(oasisMenu));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "first-menu" }));
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "second-menu" }));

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

const pick = (name: string, price: string) => ({
  name,
  price,
  details: `${name} details`,
  why: `${name} suits you`,
});

async function botWithOasisMenu(...script: Parameters<typeof scriptedAi>) {
  const ai = scriptedAi(readsMenu(oasisMenu), ...script);
  const bot = createTestBot({ ai });
  await bot.sendUpdate(photoUpdate(englishAnn));
  const session = await findActiveMenuSession(testDatabase(), await annsUserId());
  return { ai, bot, sessionId: session?.id };
}

describe("Recommendation", () => {
  it("recommends food from its button, showing 3 picks and collapsing the rest", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot, sessionId } = await botWithOasisMenu(
      recommends({
        sections: [
          {
            part: "food",
            picks: [
              {
                ...pick("Original Shawarma", "190 CZK"),
                similar: "Mega Shawarma (280 CZK): bigger, with cheese",
              },
              pick("Shish Taouk Plate", "290 CZK"),
              pick("Shawarma Menu", "260 CZK"),
              pick("Shawarma with Fries", "230 CZK"),
            ],
          },
        ],
        greatToTry: [pick("Mega Shawarma", "280 CZK")],
        watchOut: [{ name: "Mushroom Soup", reason: "mushrooms" }],
      }),
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:recommend:${sessionId}:food`, englishAnn));

    const request = ai.requests[1];
    expect(request?.system).toContain("Favourite foods describe the User's taste");
    expect(request?.system).toContain("Allergies never appear in the picks");
    expect(request?.messages[0]?.content).toContain(
      "The User asks what food (savoury dishes) to order.",
    );
    expect(request?.messages[0]?.content).toContain(
      "- Original Shawarma | 190 CZK | Meat, dressing, pickles in a tortilla",
    );
    expect(sentTexts(bot).at(-1)).toBe(
      [
        "<b>🍽 Food</b>",
        "",
        "<b>Original Shawarma</b> · 190 CZK",
        "Original Shawarma details",
        "💡 Original Shawarma suits you",
        "↔️ Similar: Mega Shawarma (280 CZK): bigger, with cheese",
        "",
        "<b>Shish Taouk Plate</b> · 290 CZK",
        "Shish Taouk Plate details",
        "💡 Shish Taouk Plate suits you",
        "",
        "<b>Shawarma Menu</b> · 260 CZK",
        "Shawarma Menu details",
        "💡 Shawarma Menu suits you",
        "",
        "<blockquote expandable><b>1 more pick</b>",
        "",
        "<b>Shawarma with Fries</b> · 230 CZK",
        "Shawarma with Fries details",
        "💡 Shawarma with Fries suits you</blockquote>",
        "",
        "<b>🎲 Great to try</b>",
        "",
        "<b>Mega Shawarma</b> · 280 CZK",
        "Mega Shawarma details",
        "💡 Mega Shawarma suits you",
        "",
        "<blockquote expandable><b>⚠️ Watch out</b> (1)",
        "• <b>Mushroom Soup</b>: mushrooms</blockquote>",
      ].join("\n"),
    );
  });

  it("asks the User to confirm with the staff when they have allergies", async () => {
    await givenAnnsFoodProfile({ ...completeProfile, allergies: ["peanuts"] });
    const { bot, sessionId } = await botWithOasisMenu(
      recommends({ sections: [{ part: "drinks", picks: [pick("Ayran", "60 CZK")] }] }),
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:recommend:${sessionId}:drinks`, englishAnn));

    expect(sentTexts(bot).at(-1)).toMatch(
      /<i>⚠️ You have allergies: please confirm the ingredients with the staff before you order.<\/i>$/,
    );
  });

  it("never shows a dish from watch out among the picks, whatever the AI says", async () => {
    await givenAnnsFoodProfile({ ...completeProfile, allergies: ["tree nuts"] });
    const { bot, sessionId } = await botWithOasisMenu(
      recommends({
        sections: [
          { part: "food", picks: [pick("Chicken Kabsa", "250 CZK"), pick("Koshari", "200 CZK")] },
        ],
        greatToTry: [{ ...pick("Lamb Mansaf", "290 CZK"), details: "-" }],
        watchOut: [
          { name: "chicken kabsa", reason: "roasted nuts" },
          { name: "Lamb Mansaf", reason: "roasted nuts" },
        ],
      }),
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:recommend:${sessionId}:food`, englishAnn));

    const reply = sentTexts(bot).at(-1);
    expect(reply).toContain("<b>Koshari</b>");
    expect(reply).not.toContain("<b>Chicken Kabsa</b> ·");
    expect(reply).not.toContain("Great to try");
    expect(reply).toContain("• <b>Lamb Mansaf</b>: roasted nuts");
  });

  it("escapes what the AI writes, so its text can't break the message", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { bot, sessionId } = await botWithOasisMenu(
      recommends({
        sections: [{ part: "food", picks: [{ name: "Fish & <chips>", why: "crispy" }] }],
      }),
    );

    await bot.sendUpdate(buttonTapUpdate(`menu:recommend:${sessionId}:food`, englishAnn));

    expect(sentTexts(bot).at(-1)).toContain("<b>Fish &amp; &lt;chips&gt;</b>");
  });

  it("answers a wish the User types after sending a menu", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const { ai, bot } = await botWithOasisMenu(
      menuWish("something light, no meat"),
      recommends({ sections: [{ part: "food", picks: [pick("Falafel Plate", "160 CZK")] }] }),
    );

    await bot.sendUpdate(textUpdate("I want something light, no meat", englishAnn));

    expect(ai.requests[1]?.tools.map((tool) => tool.name)).toContain("recommend_from_menu");
    expect(ai.requests[1]?.system).toContain("The User is looking at a menu from Oasis Prague");
    expect(ai.requests[2]?.messages[0]?.content).toContain(
      'The User says: "something light, no meat".',
    );
    expect(sentTexts(bot).at(-1)).toContain("<b>Falafel Plate</b> · 160 CZK");
  });

  it("says the menu is gone when its button belongs to no menu of the User", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot();

    await bot.sendUpdate(buttonTapUpdate("menu:recommend:999:food", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("I don't have this menu anymore")]);
  });
});

describe("Menu during Onboarding", () => {
  const { drinks: _drinks, ...almostCompleteProfile } = completeProfile;

  it("saves a Menu as pending and shows it once the Food Profile is complete", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(
      saveProfile({ drinks: { alcohol: false, preferences: "green tea" } }),
      says("Thanks!"),
      readsMenu(oasisMenu),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "early-menu" }));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("Got your menu!")]);
    expect(ai.requests).toEqual([]);

    await bot.sendUpdate(textUpdate("No alcohol, green tea", englishAnn));

    expect(sentTexts(bot)).toEqual([
      expect.stringContaining("Got your menu!"),
      expect.stringContaining("Your Food Profile is ready!"),
      oasisFoodOverview,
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
