import { describe, expect, it } from "vitest";
import { users } from "../src/database/schema.js";
import { testDatabase } from "./database.js";
import { ann as annDefaults, createTestBot, textUpdate } from "./harness.js";

const ann = { ...annDefaults, username: "ann_eats", language_code: "uk" };

describe("users", () => {
  it("creates a User on the first update from a new Telegram ID", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(textUpdate("hi", ann));

    expect(await testDatabase().select().from(users)).toEqual([
      expect.objectContaining({
        telegramId: 42,
        username: "ann_eats",
        firstName: "Ann",
        languageCode: "uk",
      }),
    ]);
  });

  it("does not duplicate a returning User and refreshes their Telegram details", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(textUpdate("hi", ann));
    await bot.sendUpdate(
      textUpdate("hi again", { ...ann, username: "ann_cooks", language_code: "en" }),
    );

    expect(await testDatabase().select().from(users)).toEqual([
      expect.objectContaining({ telegramId: 42, username: "ann_cooks", languageCode: "en" }),
    ]);
  });
});
