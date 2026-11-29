import { describe, expect, it } from "vitest";
import { createTestBot, textUpdate } from "./harness.js";

describe("bot", () => {
  it('replies "hello weekend" to any text message', async () => {
    const bot = createTestBot();

    await bot.sendUpdate(textUpdate("what should I order?"));

    expect(bot.calls).toEqual([
      {
        method: "sendMessage",
        payload: expect.objectContaining({ chat_id: 42, text: "hello weekend" }),
      },
    ]);
  });
});
