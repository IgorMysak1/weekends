import { describe, expect, it } from "vitest";
import { type FoodProfileChanges, updateFoodProfile } from "../src/food-profile-store.js";
import { findActiveMenuSession } from "../src/menu-sessions.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { menuLink, menuUnreadable, saveProfile, says, scriptedAi } from "./fake-ai.js";
import {
  ann,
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
  favoriteFoods: ["pad thai"],
  spiceLevel: "hot",
  drinks: { alcohol: true, preferences: "dry white wine" },
  adventurousness: "balanced",
};

async function annsUserId() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  return user.id;
}

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  await updateFoodProfile(testDatabase(), await annsUserId(), changes);
}

const recommendation = "🥇 <b>Pad thai</b> (12 €): your favourite, made hot.";

describe("Menu → Recommendation", () => {
  it("answers a menu photo with a Recommendation based on the Food Profile", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(says(recommendation));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "menu-photo" }));

    expect(sentTexts(bot)).toEqual([recommendation]);
    const [request] = ai.requests;
    expect(request?.system).toContain('"pad thai"');
    expect(request?.system).toContain("Allergies never appear in the top picks");
    expect(request?.messages[0]?.content).toContainEqual({
      type: "image",
      mediaType: "image/jpeg",
      data: Buffer.from("file:menu-photo").toString("base64"),
    });
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      source: "photos",
      fileIds: ["menu-photo"],
      pending: false,
    });
  });

  it("calls documents unsupported, PDFs included", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(documentUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/can't read that/)]);
  });

  it("answers a menu link the AI recognises with a Recommendation from the fetched page", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(menuLink("https://example.com/menu"), says(recommendation));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(
      textUpdate("What should I get here? https://example.com/menu", englishAnn),
    );

    expect(sentTexts(bot)).toEqual([recommendation]);
    expect(ai.requests[0]?.tools.map((tool) => tool.name)).toContain("menu_received");
    expect(ai.requests[1]?.messages[0]?.content).toEqual(
      expect.arrayContaining([
        { type: "url", url: "https://example.com/menu" },
        { type: "text", text: "The User added: What should I get here? https://example.com/menu" },
      ]),
    );
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      source: "url",
      url: "https://example.com/menu",
    });
  });

  it("collects an album into one Menu Session and answers it once, with every photo", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(says(recommendation));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(
      photoUpdate(englishAnn, {
        fileId: "page-1",
        mediaGroupId: "album",
        caption: "Dinner for one",
      }),
    );
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-2", mediaGroupId: "album" }));
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "page-3", mediaGroupId: "album" }));
    await bot.settle();

    expect(sentTexts(bot)).toEqual([recommendation]);
    const content = ai.requests[0]?.messages[0]?.content;
    const images = (Array.isArray(content) ? content : [])
      .filter((part) => part.type === "image")
      .map((image) => Buffer.from(image.type === "image" ? image.data : "", "base64").toString());
    expect(images).toEqual(["file:page-1", "file:page-2", "file:page-3"]);
    expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
      fileIds: ["page-1", "page-2", "page-3"],
      note: "Dinner for one",
    });
  });

  it("closes the previous Menu Session when a new Menu arrives", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(says(recommendation), says(recommendation));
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

  it("reads the menu straight from the data a JavaScript-rendered page carries", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(menuLink("https://menu.example.com/kitchen"), says(recommendation));
    const nextData = { props: { menu: [{ name: "Pad thai", price: 1200, available: true }] } };
    const bot = createTestBot({
      ai,
      pages: {
        "https://menu.example.com/kitchen": `<title>Thai Corner</title><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script>`,
      },
    });

    await bot.sendUpdate(textUpdate("https://menu.example.com/kitchen", englishAnn));

    expect(sentTexts(bot)).toEqual([recommendation]);
    const content = ai.requests[1]?.messages[0]?.content;
    expect(content).toContainEqual({
      type: "text",
      text: expect.stringContaining("- Pad thai | price: 1200"),
    });
    expect(content).not.toContainEqual(expect.objectContaining({ type: "url" }));
  });

  it("reads every tab of a menu site and tells the AI which tabs it couldn't read", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const link = "https://menu.example.com/en/section:food";
    const ai = scriptedAi(menuLink(link), says(recommendation));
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
    const bot = createTestBot({
      ai,
      pages: {
        [link]: tabPage({ id: "c1", name: "MAINS" }, "Pad thai", 1200),
        "https://menu.example.com/en/section:drinks": tabPage(
          { id: "c2", name: "TEA" },
          "Thai iced tea",
          300,
        ),
      },
    });

    await bot.sendUpdate(textUpdate(link, englishAnn));

    expect(ai.requests[1]?.messages[0]?.content).toContainEqual({
      type: "text",
      text: [
        `Here's the menu, read from ${link}:`,
        "",
        "Page title: Thai Corner",
        "Currency: THB",
        "Prices are copied from the page data and may be in minor units (e.g. 4500 = 45.00).",
        'The User\'s link opened the "FOOD" tab. The other tabs below were read too.',
        "",
        "## FOOD",
        "### MAINS",
        "- Pad thai | price: 1200",
        "",
        "## DRINKS",
        "### TEA",
        "- Thai iced tea | price: 300",
        "",
        "Tabs that couldn't be read, so you haven't seen them: WINE.",
      ].join("\n"),
    });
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

  it("asks the User to confirm with the staff when they have allergies", async () => {
    await givenAnnsFoodProfile({ ...completeProfile, allergies: ["peanuts"] });
    const ai = scriptedAi(says(recommendation));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([
      `${recommendation}\n\n<i>⚠️ You have allergies: please confirm the ingredients with the staff before you order.</i>`,
    ]);
  });

  it("tells the User something went wrong when the AI fails", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ ai: scriptedAi(new Error("Claude is down")) });

    await bot.sendUpdate(photoUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("something went wrong")]);
  });

  it("leaves worth a try out for a User who sticks to favourites", async () => {
    await givenAnnsFoodProfile({ ...completeProfile, adventurousness: "stick_to_favorites" });
    const ai = scriptedAi(says(recommendation));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn));

    expect(ai.requests[0]?.system).toContain("No worth a try section");
    expect(ai.requests[0]?.system).not.toContain("🎲 Worth a try");
  });

  it("splits a Recommendation longer than Telegram's limit into several messages", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const longParagraph = `🥇 ${"Pad thai, ".repeat(300).trim()}`;
    const ai = scriptedAi(says(`${longParagraph}\n\n${longParagraph}`));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(photoUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([longParagraph, longParagraph]);
  });

  describe("during Onboarding", () => {
    const { drinks: _drinks, ...almostCompleteProfile } = completeProfile;

    it("saves a Menu as pending and answers it once the Food Profile is complete", async () => {
      await givenAnnsFoodProfile(almostCompleteProfile);
      const ai = scriptedAi(
        saveProfile({ drinks: { alcohol: false, preferences: "green tea" } }),
        says("Thanks!"),
        says(recommendation),
      );
      const bot = createTestBot({ ai });

      await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "early-menu" }));

      expect(sentTexts(bot)).toEqual([expect.stringContaining("Got your menu!")]);
      expect(ai.requests).toEqual([]);
      expect(await findActiveMenuSession(testDatabase(), await annsUserId())).toMatchObject({
        pending: true,
      });

      await bot.sendUpdate(textUpdate("No alcohol, green tea", englishAnn));

      expect(sentTexts(bot)).toEqual([
        expect.stringContaining("Got your menu!"),
        expect.stringContaining("Your Food Profile is ready!"),
        recommendation,
      ]);
      expect(ai.requests[2]?.messages[0]?.content).toContainEqual(
        expect.objectContaining({
          type: "image",
          data: Buffer.from("file:early-menu").toString("base64"),
        }),
      );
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
});
