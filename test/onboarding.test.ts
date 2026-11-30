import { describe, expect, it } from "vitest";
import {
  type FoodProfileChanges,
  findFoodProfile,
  updateFoodProfile,
} from "../src/food-profile-store.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { saveProfile, says, scriptedAi, streams } from "./fake-ai.js";
import { ann, commandUpdate, createTestBot, sentTexts, textUpdate } from "./harness.js";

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

  it("shows a Thinking… draft while waiting for the AI, then sends the reply", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("What's your diet?")) });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));

    expect(bot.calls.map((call) => call.method)).toEqual(["sendMessageDraft", "sendMessage"]);
    expect(bot.calls[0]?.payload).toMatchObject({ chat_id: ann.id, text: "" });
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

  it("starts after the /start greeting by asking the first missing fact, offering the choices in the text", async () => {
    const ai = scriptedAi();
    const bot = createTestBot({ ai });

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot)).toEqual([
      expect.stringMatching(/^Hi, Ann!/),
      "What do you eat: everything, vegetarian, vegan, pescatarian, or something else?",
    ]);
    expect(bot.calls.at(-1)?.payload.reply_markup).toBeUndefined();
    expect(ai.requests).toEqual([]);
  });

  it("asks only about what's missing when a partly filled User sends /start", async () => {
    await givenAnnsFoodProfile({ diet: "vegan", allergies: [] });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot).at(-1)).toBe(
      "Are there foods you avoid, like intolerances, religious reasons or simple dislikes? Say none if there aren't.",
    );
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
      {
        role: "assistant",
        content: "What do you eat: everything, vegetarian, vegan, pescatarian, or something else?",
      },
      { role: "user", content: "vegan" },
    ]);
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

  it("tells the AI to offer the choices when it asks about a fixed-choice fact", async () => {
    await givenAnnsFoodProfile({
      diet: "vegan",
      allergies: [],
      avoid: [],
      favoriteFoods: ["ramen"],
    });
    const ai = scriptedAi(says("How spicy do you like it: not at all, mild, medium or hot?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("ok", englishAnn));

    expect(ai.requests[0]?.system).toContain(
      "Ask next about: spice tolerance (none, mild, medium or hot)",
    );
    expect(ai.requests[0]?.system).toContain("list the choices in your question");
    expect(bot.calls.at(-1)?.payload.reply_markup).toBeUndefined();
  });

  it("streams the reply into the draft word by word, then sends the final message", async () => {
    const bot = createTestBot({
      ai: scriptedAi(streams("What ", "do you ", "eat?")),
    });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));

    expect(bot.calls.map((call) => [call.method, call.payload.text])).toEqual([
      ["sendMessageDraft", ""],
      ["sendMessageDraft", "What "],
      ["sendMessageDraft", "What do you "],
      ["sendMessageDraft", "What do you eat?"],
      ["sendMessage", "What do you eat?"],
    ]);
  });
});
