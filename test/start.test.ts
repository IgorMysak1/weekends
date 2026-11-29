import { describe, expect, it } from "vitest";
import { ann, commandUpdate, createTestBot, sentTexts } from "./harness.js";

describe("/start", () => {
  it("greets the User in English and explains how to use the bot for food", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", { ...ann, language_code: "en" }));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^Hi, Ann!.*menu/s)]);
  });

  it("greets a User whose Telegram language is Ukrainian in Ukrainian", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", { ...ann, language_code: "uk" }));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^Привіт, Ann!.*меню/s)]);
  });

  it.each([
    ["missing", undefined],
    ["unknown", "xx"],
  ])("falls back to English when the language code is %s", async (_case, languageCode) => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", { ...ann, language_code: languageCode }));

    expect(sentTexts(bot)).toEqual([expect.stringMatching(/^Hi, Ann!/)]);
  });
});
