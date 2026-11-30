import { describe, expect, it } from "vitest";
import { ann, createTestBot, photoUpdate, sentTexts, stickerUpdate } from "./harness.js";

describe("unsupported messages", () => {
  it("answers a sticker with a hint about what the User can send", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(stickerUpdate({ ...ann, language_code: "en" }));

    expect(bot.calls).toEqual([
      {
        method: "sendMessage",
        payload: expect.objectContaining({
          chat_id: 42,
          text: expect.stringMatching(/can't read that.*menu/s),
        }),
      },
    ]);
  });

  it("gives the hint in the User's Telegram language", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(stickerUpdate({ ...ann, language_code: "uk" }));

    expect(bot.calls).toEqual([
      {
        method: "sendMessage",
        payload: expect.objectContaining({ text: expect.stringMatching(/^🤔 Вибач.*меню/s) }),
      },
    ]);
  });

  it("does not call a photo unsupported, because photos are a way to send a Menu", async () => {
    const bot = createTestBot();

    await bot.sendUpdate(photoUpdate({ ...ann, language_code: "en" }));

    expect(sentTexts(bot)).not.toContainEqual(expect.stringMatching(/can't read that/));
  });
});
