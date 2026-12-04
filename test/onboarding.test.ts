import { describe, expect, it } from "vitest";
import type { AiRequest } from "../src/ai-provider.js";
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
  adventurousness: "surprise_me",
};

const completeProfile: FoodProfileChanges = {
  ...almostCompleteProfile,
  drinks: { alcohol: false, preferences: "green tea" },
};

const firstQuestions = [
  "🥗 <b>Let's start with what you eat</b>",
  "",
  "1. What's your diet: you eat everything, vegetarian, vegan, pescatarian, or something else?",
  "2. Do you have any food allergies?",
  "3. Is there anything you don't eat (an intolerance, religion, or you just don't like it)?",
  "",
  `<i>You can answer everything in one message, e.g. "I eat everything, allergic to nuts, don't like mushrooms".</i>`,
].join("\n");

async function givenAnnsFoodProfile(changes: FoodProfileChanges) {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  await updateFoodProfile(testDatabase(), user.id, changes);
}

async function annsFoodProfile() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  return findFoodProfile(testDatabase(), user.id);
}

function lastToolResult(request: AiRequest | undefined): string {
  const content = request?.messages.at(-1)?.content;
  const result = Array.isArray(content)
    ? content.find((part) => part.type === "tool_result")
    : undefined;
  return result?.type === "tool_result" ? result.content : "";
}

function sentMessages(bot: ReturnType<typeof createTestBot>) {
  return bot.calls.filter((call) => call.method === "sendMessage").map((call) => call.payload);
}

describe("Onboarding", () => {
  it("saves the answers the AI extracts with save_profile and sends its next questions as HTML", async () => {
    const ai = scriptedAi(
      saveProfile({ diet: "vegan", allergies: ["peanuts"], favoriteFoods: ["pad thai"] }),
      says("<b>Got it!</b> How spicy do you like your food?"),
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
    expect(sentMessages(bot)).toEqual([
      expect.objectContaining({
        text: "<b>Got it!</b> How spicy do you like your food?",
        parse_mode: "HTML",
      }),
    ]);
  });

  it("sends everything the AI writes in one turn as one message", async () => {
    await givenAnnsFoodProfile({ diet: "vegan", allergies: [], avoid: [] });
    const ai = scriptedAi(
      saveProfile(
        { favoriteFoods: ["curry"], spiceLevel: "hot" },
        "Thanks, noted: you love spicy food 🌶️",
      ),
      says("Do you drink alcohol? What do you like to drink?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Curry, the hotter the better", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "Thanks, noted: you love spicy food 🌶️\n\nDo you drink alcohol? What do you like to drink?",
    ]);
  });

  it("keeps the earlier text in the draft while the AI writes the rest of the turn", async () => {
    const ai = scriptedAi(
      { ...saveProfile({ diet: "vegan" }, "Noted."), chunks: ["Noted."] },
      streams("Any ", "allergies?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("vegan", englishAnn));

    expect(
      bot.calls
        .filter((call) => call.method === "sendMessageDraft")
        .map((call) => call.payload.text),
    ).toEqual(["💭 Thinking", "Noted.", "Noted.\n\nAny ", "Noted.\n\nAny allergies?"]);
  });

  it("finishes with a summary of everything saved, so the User can review it", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(
      saveProfile({ drinks: { alcohol: true, preferences: "dry white wine" } }),
      says("Thanks, that's everything!"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Yes, dry white wine", englishAnn));

    expect(sentTexts(bot)).toEqual([
      [
        "Thanks, that's everything!",
        "",
        "✅ <b>Your Food Profile is ready!</b>",
        "",
        "🥗 <b>Diet:</b> vegan",
        "⚠️ <b>Allergies:</b> none",
        "🚫 <b>Don't eat:</b> mushrooms",
        "❤️ <b>Favourites:</b> pad thai",
        "🌶️ <b>Spice level:</b> hot",
        "🍷 <b>Drinks:</b> alcohol, dry white wine",
        "🎲 <b>Adventurousness:</b> surprise me",
        "",
        `Anything to fix? Just write it, e.g. <i>"I'm not allergic to nuts anymore"</i>.`,
        "If everything's right, send me a restaurant menu 📸",
      ].join("\n"),
    ]);
  });

  it("keeps the system prompt fixed within a turn, so Claude's replayed thinking stays valid", async () => {
    const ai = scriptedAi(saveProfile({ diet: "vegan" }), says("Any allergies?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("vegan", englishAnn));

    expect(ai.requests[1]?.system).toBe(ai.requests[0]?.system);
  });

  it("tells the AI the profile is complete so it only thanks the User", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(saveProfile({ drinks: { alcohol: false } }), says("Thanks!"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("No alcohol", englishAnn));

    expect(lastToolResult(ai.requests[1])).toContain("The Food Profile is complete");
  });

  it("steers the next message to the missing facts of the next question group", async () => {
    const ai = scriptedAi(
      saveProfile({ diet: "vegan", allergies: [], favoriteFoods: ["sushi"] }),
      says("Anything you don't eat?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Vegan, no allergies, love sushi", englishAnn));

    expect(lastToolResult(ai.requests[1])).toContain(
      "Otherwise, ask next, all in one message: foods they avoid for any reason: intolerance, religion or dislike (or none).",
    );
  });

  it("gives the AI the conversation so far, so short answers make sense", async () => {
    const ai = scriptedAi(
      says("Nice to meet you! Do you have any food allergies?"),
      saveProfile({ allergies: [] }),
      says("Great. Anything you don't eat?"),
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

    expect(bot.calls.map((call) => [call.method, call.payload.text])).toEqual([
      ["sendMessageDraft", "💭 Thinking"],
      ["sendMessage", "What's your diet?"],
    ]);
  });

  it("streams the reply into the draft as plain text, then sends the formatted message", async () => {
    const bot = createTestBot({ ai: scriptedAi(streams("<b>What", "</b> do you ", "eat?")) });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));

    expect(bot.calls.map((call) => [call.method, call.payload.text])).toEqual([
      ["sendMessageDraft", "💭 Thinking"],
      ["sendMessageDraft", "What"],
      ["sendMessageDraft", "What do you "],
      ["sendMessageDraft", "What do you eat?"],
      ["sendMessage", "<b>What</b> do you eat?"],
    ]);
  });

  it("falls back to plain text when the AI's formatting is broken", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("<b>Any allergies?")) });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));

    const plainReply = sentMessages(bot).at(-1);
    expect(plainReply?.text).toBe("Any allergies?");
    expect(plainReply).not.toHaveProperty("parse_mode");
  });

  it("tells the User something went wrong when the AI fails, without crashing", async () => {
    const bot = createTestBot({ ai: scriptedAi(new Error("overloaded")) });

    await expect(bot.sendUpdate(textUpdate("Hi!", englishAnn))).resolves.toBeUndefined();

    expect(sentTexts(bot)).toEqual([
      "😕 Sorry, something went wrong on my side. Please try again.",
    ]);
  });

  it("keeps the conversation intact after a failed AI call, so retrying works", async () => {
    const ai = scriptedAi(new Error("overloaded"), says("What's your diet?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Hi!", englishAnn));
    await bot.sendUpdate(textUpdate("Hi again!", englishAnn));

    expect(ai.requests[1]?.messages).toEqual([{ role: "user", content: "Hi again!" }]);
  });

  it("starts after the /start greeting with the first group of questions, choices in the text", async () => {
    const ai = scriptedAi();
    const bot = createTestBot({ ai });

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^👋 <b>Hi, Ann!<\/b>/), firstQuestions]);
    expect(bot.calls.at(-1)?.payload).toMatchObject({ parse_mode: "HTML" });
    expect(ai.requests).toEqual([]);
  });

  it("asks only what's missing from the group when a partly filled User sends /start", async () => {
    await givenAnnsFoodProfile({ diet: "vegan", allergies: [] });
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot).at(-1)).toBe(
      [
        "🥗 <b>Let's start with what you eat</b>",
        "",
        "Is there anything you don't eat (an intolerance, religion, or you just don't like it)?",
      ].join("\n"),
    );
  });

  it("doesn't start Onboarding again for a User whose Food Profile is complete", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^👋 <b>Hi, Ann!/)]);
  });

  it("lets the AI see the questions /start asked", async () => {
    const ai = scriptedAi(saveProfile({ diet: "vegan" }), says("Any allergies?"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(commandUpdate("start", englishAnn));
    await bot.sendUpdate(textUpdate("vegan", englishAnn));

    expect(ai.requests[0]?.messages).toEqual([
      { role: "user", content: "/start" },
      { role: "assistant", content: firstQuestions },
      { role: "user", content: "vegan" },
    ]);
  });

  it("falls back to its own questions when the AI saves but says nothing", async () => {
    const ai = scriptedAi(saveProfile({ diet: "vegan", allergies: [], avoid: [] }), says(""));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("vegan, no allergies, I eat anything", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^❤️ <b>Now, what you love<\/b>/)]);
  });

  it("falls back to the summary alone when the AI completes the profile but says nothing", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(saveProfile({ drinks: { alcohol: false } }), says(""));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("no", englishAnn));

    expect(sentTexts(bot)).toEqual([
      expect.stringMatching(/^✅ <b>Your Food Profile is ready!<\/b>/),
    ]);
  });
});

describe("Follow-up questions at the end of Onboarding", () => {
  it("keeps Onboarding open while a follow-up is pending, even when every fact is answered", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(
      saveProfile({ drinks: { alcohol: true, preferences: "wine" }, needsClarification: true }),
      says("Which wine: red, white or both?"),
      saveProfile({ drinks: { alcohol: true, preferences: "dry white wine" } }),
      says("Perfect, thanks!"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Yes, wine", englishAnn));
    await bot.sendUpdate(textUpdate("Dry white", englishAnn));

    expect(sentTexts(bot)).toEqual([
      "Which wine: red, white or both?",
      expect.stringMatching(/^Perfect, thanks!\n\n✅ <b>Your Food Profile is ready!<\/b>/),
    ]);
    expect(ai.requests[2]?.system).toContain("onboarding the User");
    expect(ai.requests[2]?.messages.slice(0, 3)).toEqual([
      { role: "user", content: "Yes, wine" },
      { role: "assistant", content: "Which wine: red, white or both?" },
      { role: "user", content: "Dry white" },
    ]);
    expect((await annsFoodProfile()).drinks).toEqual({
      alcohol: true,
      preferences: "dry white wine",
    });
  });

  it("tells the AI to finish its follow-ups instead of thanking the User", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(
      saveProfile({ drinks: { alcohol: true }, needsClarification: true }),
      says("What do you like to drink?"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Yes", englishAnn));

    expect(lastToolResult(ai.requests[1])).toContain("Ask your follow-up questions now");
    expect(lastToolResult(ai.requests[1])).not.toContain(
      "Write one short, warm thank-you sentence",
    );
  });

  it("starts the profile chat only once the follow-ups are answered", async () => {
    await givenAnnsFoodProfile(almostCompleteProfile);
    const ai = scriptedAi(
      saveProfile({ drinks: { alcohol: true }, needsClarification: true }),
      says("What do you like to drink?"),
      saveProfile({ drinks: { alcohol: true, preferences: "beer" } }),
      says("Cheers!"),
      says("Send me a menu!"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("Yes", englishAnn));
    await bot.sendUpdate(textUpdate("Beer", englishAnn));
    await bot.sendUpdate(textUpdate("hello", englishAnn));

    expect(ai.requests[4]?.system).toContain("Onboarding is done");
  });
});

describe("After Onboarding", () => {
  it("lets the User change the Food Profile by just saying so", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(
      saveProfile({ diet: "vegetarian" }),
      says("✏️ Updated: <b>diet</b> → vegetarian"),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("I've gone vegetarian", englishAnn));

    expect((await annsFoodProfile()).diet).toBe("vegetarian");
    expect(ai.requests[0]?.system).toContain("Onboarding is done");
    expect(ai.requests[0]?.tools.map((tool) => tool.name)).toEqual([
      "save_profile",
      "menu_received",
      "find_place",
    ]);
    expect(sentTexts(bot)).toEqual(["✏️ Updated: <b>diet</b> → vegetarian"]);

    await bot.sendUpdate(commandUpdate("profile", englishAnn));
    expect(sentTexts(bot).at(-1)).toContain("<b>Diet:</b> vegetarian");
  });

  it("never shows the User a tool call the AI wrote as text", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(
      saveProfile({ favoriteFoods: ["pad thai", "kebab"] }),
      says(
        `save_profile favoriteFoods='["pad thai", "kebab"]'>\n\n✏️ <b>Favourites:</b> pad thai, kebab`,
      ),
    );
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("I forgot: I love kebab", englishAnn));

    expect(sentTexts(bot)).toEqual(["✏️ <b>Favourites:</b> pad thai, kebab"]);
  });

  it("asks for a Menu when the AI has nothing to say", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const bot = createTestBot({ ai: scriptedAi(says("")) });

    await bot.sendUpdate(textUpdate("hello", englishAnn));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^📸 Send me a restaurant menu/)]);
  });

  it("answers a food question helpfully when there is no Menu", async () => {
    await givenAnnsFoodProfile(completeProfile);
    const ai = scriptedAi(says("Ramen loves a cold green tea 🍵"));
    const bot = createTestBot({ ai });

    await bot.sendUpdate(textUpdate("What goes well with ramen?", englishAnn));

    expect(ai.requests[0]?.system).toContain("Answer questions about food and drinks helpfully");
    expect(ai.requests[0]?.messages).toEqual([
      { role: "user", content: "What goes well with ramen?" },
    ]);
    expect(sentTexts(bot)).toEqual(["Ramen loves a cold green tea 🍵"]);
  });
});
