import { describe, expect, it } from "vitest";
import {
  type FoodProfileChanges,
  findFoodProfile,
  updateFoodProfile,
} from "../src/food-profile-store.js";
import { EMPTY_FOOD_PROFILE } from "../src/food-profile.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { says, scriptedAi } from "./fake-ai.js";
import { ann, commandUpdate, createTestBot, sentTexts, textUpdate } from "./harness.js";

const englishAnn = { ...ann, language_code: "en" };

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  await updateFoodProfile(testDatabase(), user.id, changes);
  return user.id;
}

describe("/profile", () => {
  it("says a new User's Food Profile isn't complete and lists every missing fact", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("profile", englishAnn));

    expect(sentTexts(bot)).toEqual([
      [
        "📝 <b>Your Food Profile isn't complete yet.</b> Still missing:",
        "• 🥗 Diet",
        "• ⚠️ Allergies",
        "• 🚫 Don't eat",
        "• ❤️ Favourites",
        "• 🌶️ Spice level",
        "• 🍷 Drinks",
        "• 🎲 Adventurousness",
      ].join("\n"),
    ]);
  });

  it("lists only what is still missing, counting an answer of none as answered", async () => {
    await givenAnnsFoodProfile({ diet: "vegan", allergies: [], favoriteFoods: [] });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("profile", englishAnn));

    expect(sentTexts(bot)).toEqual([
      [
        "📝 <b>Your Food Profile isn't complete yet.</b> Still missing:",
        "• 🚫 Don't eat",
        "• ❤️ Favourites",
        "• 🌶️ Spice level",
        "• 🍷 Drinks",
        "• 🎲 Adventurousness",
      ].join("\n"),
    ]);
  });

  it("shows a complete Food Profile readably", async () => {
    await givenAnnsFoodProfile({
      diet: "other",
      dietNote: "no red meat",
      allergies: ["peanuts", "shrimp"],
      avoid: [],
      favoriteFoods: ["pad thai", "sushi"],
      spiceLevel: "hot",
      drinks: { alcohol: true, preferences: "dry white wine" },
      adventurousness: "surprise_me",
      budget: "up to 30 EUR",
    });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("profile", englishAnn));

    expect(sentTexts(bot)).toEqual([
      [
        "👤 <b>Your Food Profile</b>",
        "",
        "🥗 <b>Diet:</b> other (no red meat)",
        "⚠️ <b>Allergies:</b> peanuts, shrimp",
        "🚫 <b>Don't eat:</b> none",
        "❤️ <b>Favourites:</b> pad thai, sushi",
        "🌶️ <b>Spice level:</b> hot",
        "🍷 <b>Drinks:</b> alcohol, dry white wine",
        "🎲 <b>Adventurousness:</b> surprise me",
        "💰 <b>Budget:</b> up to 30 EUR",
        "",
        "<i>Want to change something? Just tell me.</i>",
      ].join("\n"),
    ]);
  });

  it("drops the diet note once the diet is no longer other", async () => {
    await givenAnnsFoodProfile({ diet: "other", dietNote: "no red meat" });
    await givenAnnsFoodProfile({
      diet: "vegan",
      allergies: [],
      avoid: [],
      favoriteFoods: ["tofu"],
      spiceLevel: "mild",
      drinks: { alcohol: false, preferences: null },
      adventurousness: "balanced",
    });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("profile", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringContaining("🥗 <b>Diet:</b> vegan\n")]);
  });

  it("shows the Food Profile in Ukrainian for a Ukrainian User", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("profile", { ...ann, language_code: "uk" }));

    expect(sentTexts(bot)).toEqual([
      expect.stringMatching(/^📝 <b>Твій харчовий профіль ще не заповнений/),
    ]);
  });
});

describe("/reset", () => {
  it("clears the Food Profile so Onboarding starts again", async () => {
    const userId = await givenAnnsFoodProfile({ diet: "vegan", allergies: ["peanuts"] });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("reset", englishAnn));
    await bot.sendUpdate(commandUpdate("profile", englishAnn));

    expect(await findFoodProfile(testDatabase(), userId)).toEqual(EMPTY_FOOD_PROFILE);
    expect(sentTexts(bot)).toEqual([
      expect.stringMatching(/^🧹 Your Food Profile is cleared/),
      expect.stringMatching(/^🥗 <b>Let's start with what you eat<\/b>/),
      expect.stringMatching(/isn't complete yet.*• 🥗 Diet/s),
    ]);
  });

  it("forgets the earlier Onboarding conversation", async () => {
    const ai = scriptedAi(says("Any allergies?"), says("What do you eat?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("I'm vegan", englishAnn));
    await bot.sendUpdate(commandUpdate("reset", englishAnn));
    await bot.sendUpdate(textUpdate("hello", englishAnn));

    expect(ai.requests[1]?.messages).toEqual([
      { role: "user", content: "/reset" },
      {
        role: "assistant",
        content: expect.stringMatching(/^🥗 <b>Let's start with what you eat<\/b>/),
      },
      { role: "user", content: "hello" },
    ]);
  });
});
