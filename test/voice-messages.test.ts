import { describe, expect, it } from "vitest";
import type { AiResponse } from "../src/ai-provider.js";
import { type FoodProfileChanges, updateFoodProfile } from "../src/food-profile-store.js";
import { findOrCreateUser } from "../src/users.js";
import { resetDatabase, testDatabase } from "./database.js";
import { saveProfile, says, scriptedAi } from "./fake-ai.js";
import { hears } from "./fake-transcriber.js";
import {
  ann,
  commandUpdate,
  createTestBot,
  sentTexts,
  textUpdate,
  voiceUpdate,
} from "./harness.js";

const englishAnn = { ...ann, language_code: "en" };

const completeProfile: FoodProfileChanges = {
  diet: "vegan",
  allergies: [],
  avoid: ["mushrooms"],
  favoriteFoods: ["pad thai"],
  spiceLevel: "hot",
  adventurousness: "surprise_me",
  drinks: { alcohol: false, preferences: "green tea" },
};

const pleaseType = expect.stringMatching(/can't listen to this voice message.*type/s);

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  await updateFoodProfile(testDatabase(), user.id, changes);
}

async function newUser() {}

async function annWithCompleteProfile() {
  await givenAnnsFoodProfile(completeProfile);
}

async function conversation(
  setup: () => Promise<void>,
  script: AiResponse[],
  message: "typed" | "spoken",
  words: string,
) {
  await resetDatabase();
  await setup();
  const ai = scriptedAi(...script);
  const bot = createTestBot({ ai, transcriber: hears({ "voice-file": words }) });
  await bot.sendUpdate(
    message === "typed" ? textUpdate(words, englishAnn) : voiceUpdate(englishAnn),
  );
  await bot.sendUpdate(commandUpdate("profile", englishAnn));
  return { texts: sentTexts(bot), requests: ai.requests };
}

describe("Voice messages", () => {
  it("answer an Onboarding question exactly like the same typed message", async () => {
    const script = [
      saveProfile({ diet: "vegan", allergies: ["peanuts"], favoriteFoods: ["pad thai"] }),
      says("<b>Got it!</b> How spicy do you like your food?"),
    ];
    const words = "I'm vegan, allergic to peanuts and I love pad thai";
    const typed = await conversation(newUser, script, "typed", words);
    const spoken = await conversation(newUser, script, "spoken", words);

    expect(typed.texts).toContainEqual("<b>Got it!</b> How spicy do you like your food?");
    expect(spoken).toEqual(typed);
  });

  it("change the Food Profile after Onboarding exactly like the same typed message", async () => {
    const script = [
      saveProfile({ diet: "vegetarian" }),
      says("✏️ Updated: <b>diet</b> → vegetarian"),
    ];
    const words = "I've gone vegetarian";
    const typed = await conversation(annWithCompleteProfile, script, "typed", words);
    const spoken = await conversation(annWithCompleteProfile, script, "spoken", words);

    expect(typed.texts.at(-1)).toContain("<b>Diet:</b> vegetarian");
    expect(spoken).toEqual(typed);
  });

  it("ask the User to type when no transcription service is configured", async () => {
    const ai = scriptedAi();
    const bot = createTestBot({ ai });

    await bot.sendUpdate(voiceUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([pleaseType]);
    expect(ai.requests).toEqual([]);
  });

  it("ask the User to type when transcription fails", async () => {
    const ai = scriptedAi();
    const bot = createTestBot({ ai, transcriber: hears({}) });

    await bot.sendUpdate(voiceUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([pleaseType]);
    expect(ai.requests).toEqual([]);
  });

  it("ask the User to type when nothing was said", async () => {
    const ai = scriptedAi();
    const bot = createTestBot({ ai, transcriber: hears({ "voice-file": "  " }) });

    await bot.sendUpdate(voiceUpdate(englishAnn));

    expect(sentTexts(bot)).toEqual([pleaseType]);
  });

  it("ask in the User's Telegram language", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(voiceUpdate({ ...ann, language_code: "uk" }));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^🎙.*текстом/s)]);
  });
});
