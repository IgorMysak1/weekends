import { describe, expect, it } from "vitest";
import { ann, commandUpdate, createTestBot, sentTexts } from "./harness.js";

describe("/start", () => {
  it("greets the User in English and explains how to use the bot for food", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", { ...ann, language_code: "en" }));

    expect(sentTexts(bot)[0]).toMatch(/^👋 <b>Hi, Ann!<\/b>.*menu/s);
  });

  it("greets a User whose Telegram language is Ukrainian in Ukrainian", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", { ...ann, language_code: "uk" }));

    expect(sentTexts(bot)[0]).toMatch(/^👋 <b>Привіт, Ann!<\/b>.*меню/s);
  });

  it.each([
    ["missing", undefined],
    ["unknown", "xx"],
  ])("falls back to English when the language code is %s", async (_case, languageCode) => {
    const bot = createTestBot();

    await bot.sendUpdate(commandUpdate("start", { ...ann, language_code: languageCode }));

    expect(sentTexts(bot)[0]).toMatch(/^👋 <b>Hi, Ann!/);
  });
});

it("escapes HTML in the User's first name", async () => {
  const bot = createTestBot();

  await bot.sendUpdate(
    commandUpdate("start", { ...ann, first_name: "<Ann & Co>", language_code: "en" }),
  );

  expect(sentTexts(bot)[0]).toMatch(/^👋 <b>Hi, &lt;Ann &amp; Co&gt;!<\/b>/);
});
