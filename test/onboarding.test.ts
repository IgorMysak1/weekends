import { describe, expect, it } from "vitest";
import {
  type FoodProfileChanges,
  findFoodProfile,
  updateFoodProfile,
} from "../src/food-profile-store.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { saveProfile, says, scriptedAi } from "./fake-ai.js";
import {
  ann,
  buttonTapUpdate,
  commandUpdate,
  createTestBot,
  sentTexts,
  textUpdate,
} from "./harness.js";

const englishAnn = { ...ann, language_code: "en" };

const almostCompleteProfile: FoodProfileChanges = {
  diet: "vegan",
  allergies: [],
  avoid: ["mushrooms"],
  favoriteFoods: ["pad thai"],
  spiceLevel: "hot",
  drinks: { alcohol: false, preferences: "green tea" },
};

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  await updateFoodProfile(testDatabase(), user.id, changes);
}

function buttonsOf(call: { payload: Record<string, unknown> } | undefined) {
  const markup = call?.payload.reply_markup as
    | { inline_keyboard: { text: string; callback_data: string }[][] }
    | undefined;
  return markup?.inline_keyboard.flat() ?? [];
}

async function annsFoodProfile() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  return findFoodProfile(testDatabase(), user.id);
}

describe("Onboarding", () => {
  it("saves the answers the AI extracts with save_profile and sends its next question", async () => {
    const ai = scriptedAi(
      saveProfile({ diet: "vegan", allergies: ["peanuts"], favoriteFoods: ["pad thai"] }),
      says("Got it! How spicy do you like your food?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(
      textUpdate("I'm vegan, allergic to peanuts and I love pad thai", englishAnn),
    );

    expect(await annsFoodProfile()).toMatchObject({
      diet: "vegan",
      allergies: ["peanuts"],
      favoriteFoods: ["pad thai"],
      spiceLevel: null,
    });
    expect(sentTexts(bot)).toEqual(["Got it! How spicy do you like your food?"]);
  });

  it("stops asking once the Food Profile is complete and asks for a Menu", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(
      saveProfile({ adventurousness: "surprise_me" }),
      says("All set! Now send me a menu: a link, photos, text or a PDF."),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Surprise me!", englishAnn));
    await bot.sendUpdate(textUpdate("Thanks", englishAnn));

    expect((await annsFoodProfile()).adventurousness).toBe("surprise_me");
    expect(ai.requests).toHaveLength(2);
    expect(ai.requests[1]?.system).toContain("The Food Profile is complete");
    expect(sentTexts(bot)).toEqual([
      "All set! Now send me a menu: a link, photos, text or a PDF.",
      expect.stringMatching(/menu/),
    ]);
  });

  it("steers the next question to facts that are still missing", async () => {
    const ai = scriptedAi(
      saveProfile({ diet: "vegan", allergies: [], favoriteFoods: ["sushi"] }),
      says("Any foods you avoid?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Vegan, no allergies, love sushi", englishAnn));

    const followUp = ai.requests[1];
    expect(followUp?.messages.at(-1)?.content).toEqual([
      expect.objectContaining({
        type: "tool_result",
        content: "Saved. Still missing: avoid, spiceLevel, drinks, adventurousness.",
      }),
    ]);
    expect(followUp?.system).toContain("Ask next about: foods they avoid");
  });

  it("gives the AI the conversation so far, so short answers make sense", async () => {
    const ai = scriptedAi(
      says("Nice to meet you! Do you have any food allergies?"),
      saveProfile({ allergies: [] }),
      says("Great. Any foods you avoid?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));
    await bot.sendUpdate(textUpdate("none", englishAnn));

    expect(ai.requests[1]?.messages).toEqual([
      { role: "user", content: "Hi!" },
      { role: "assistant", content: "Nice to meet you! Do you have any food allergies?" },
      { role: "user", content: "none" },
    ]);
    expect((await annsFoodProfile()).allergies).toEqual([]);
  });

  it("shows typing while waiting for the AI", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("What's your diet?")) });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));

    expect(bot.calls.map((call) => call.method)).toEqual(["sendChatAction", "sendMessage"]);
    expect(bot.calls[0]?.payload).toMatchObject({ action: "typing" });
  });

  it("tells the User something went wrong when the AI fails, without crashing", async () => {
    const bot = createTestBot({ ai: scriptedAi(new Error("overloaded")) });

    await expect(bot.sendUpdate(textUpdate("Hi!", englishAnn))).resolves.toBeUndefined();

    expect(sentTexts(bot)).toEqual(["Sorry, something went wrong on my side. Please try again."]);
  });

  it("keeps the conversation intact after a failed AI call, so retrying works", async () => {
    const ai = scriptedAi(new Error("overloaded"), says("What's your diet?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));
    await bot.sendUpdate(textUpdate("Hi again!", englishAnn));

    expect(ai.requests[1]?.messages).toEqual([{ role: "user", content: "Hi again!" }]);
  });

  it("starts after the /start greeting by asking the first missing fact, with buttons", async () => {
    const ai = scriptedAi();
    const bot = createTestBot({ ai });

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot)).toEqual([
      expect.stringMatching(/^Hi, Ann!/),
      "What do you eat? Pick one, or tell me in your own words.",
    ]);
    expect(buttonsOf(bot.calls.at(-1))).toEqual([
      { text: "omnivore", callback_data: "profile:diet:omnivore" },
      { text: "vegetarian", callback_data: "profile:diet:vegetarian" },
      { text: "vegan", callback_data: "profile:diet:vegan" },
      { text: "pescatarian", callback_data: "profile:diet:pescatarian" },
      { text: "other", callback_data: "profile:diet:other" },
    ]);
    expect(ai.requests).toEqual([]);
  });

  it("asks only about what's missing when a partly filled User sends /start", async () => {
    await givenAnnsFoodProfile({ diet: "vegan", allergies: [] });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot).at(-1)).toBe(
      "Are there foods you avoid, like intolerances, religious reasons or simple dislikes? Say none if there aren't.",
    );
    expect(buttonsOf(bot.calls.at(-1))).toEqual([]);
  });

  it("doesn't start Onboarding again for a User whose Food Profile is complete", async () => {
    await givenAnnsFoodProfile({ ...almostCompleteProfile, adventurousness: "balanced" });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^Hi, Ann!/)]);
  });

  it("lets the AI see the question /start asked", async () => {
    const ai = scriptedAi(saveProfile({ diet: "vegan" }), says("Any allergies?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(commandUpdate("start", englishAnn));
    await bot.sendUpdate(textUpdate("vegan", englishAnn));

    expect(ai.requests[0]?.messages).toEqual([
      { role: "user", content: "/start" },
      { role: "assistant", content: "What do you eat? Pick one, or tell me in your own words." },
      { role: "user", content: "vegan" },
    ]);
  });

  it("offers buttons under the AI's question when the next missing fact has fixed choices", async () => {
    await givenAnnsFoodProfile({ diet: "vegan", allergies: [], avoid: [] });
    const ai = scriptedAi(
      saveProfile({ favoriteFoods: ["ramen"] }),
      says("Ramen, nice! How spicy do you like it?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("I love ramen", englishAnn));

    expect(buttonsOf(bot.calls.at(-1)).map((button) => button.callback_data)).toEqual([
      "profile:spiceLevel:none",
      "profile:spiceLevel:mild",
      "profile:spiceLevel:medium",
      "profile:spiceLevel:hot",
    ]);
  });

  it("fills a fact straight from a button tap, without calling the AI, and asks the next one", async () => {
    const ai = scriptedAi();
    const bot = createTestBot({ ai });

    await bot.sendUpdate(buttonTapUpdate("profile:diet:pescatarian", englishAnn));

    expect((await annsFoodProfile()).diet).toBe("pescatarian");
    expect(ai.requests).toEqual([]);
    expect(bot.calls.map((call) => call.method)).toEqual([
      "answerCallbackQuery",
      "editMessageReplyMarkup",
      "sendMessage",
    ]);
    expect(sentTexts(bot)).toEqual(["Do you have any food allergies? Say none if you don't."]);
  });

  it("finishes Onboarding when a button tap answers the last missing fact", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const bot = createTestBot();

    await bot.sendUpdate(buttonTapUpdate("profile:adventurousness:balanced", englishAnn));

    expect((await annsFoodProfile()).adventurousness).toBe("balanced");
    expect(sentTexts(bot)).toEqual([
      expect.stringMatching(/^Thanks, your Food Profile is complete!/),
    ]);
  });

  it("lets the AI see a button answer in the conversation", async () => {
    const ai = scriptedAi(saveProfile({ allergies: [] }), says("Any foods you avoid?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(buttonTapUpdate("profile:diet:vegan", englishAnn));
    await bot.sendUpdate(textUpdate("none", englishAnn));

    expect(ai.requests[0]?.messages).toEqual([
      { role: "user", content: "Diet: vegan" },
      { role: "assistant", content: "Do you have any food allergies? Say none if you don't." },
      { role: "user", content: "none" },
    ]);
  });

  it("ignores a tap on a button with an unknown choice", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(buttonTapUpdate("profile:diet:carnivore", englishAnn));

    expect((await annsFoodProfile()).diet).toBeNull();
    expect(bot.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
  });

  it("falls back to its own question when the AI saves but says nothing", async () => {
    const ai = scriptedAi(saveProfile({ diet: "vegan" }), says(""));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("vegan", englishAnn));

    expect(sentTexts(bot)).toEqual(["Do you have any food allergies? Say none if you don't."]);
  });

  it("falls back to its own done message when the AI completes the profile but says nothing", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(saveProfile({ adventurousness: "balanced" }), says(""));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("balanced", englishAnn));

    expect(sentTexts(bot)).toEqual([
      expect.stringMatching(/^Thanks, your Food Profile is complete!/),
    ]);
  });
});
