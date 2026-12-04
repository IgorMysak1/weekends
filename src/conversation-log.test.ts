import { describe, expect, it } from "vitest";
import type { AiProvider } from "./ai-provider.js";
import { loggedAi, loggedPlaces, updateLine, apiCallLines } from "./conversation-log.js";
import type { PlacesClient } from "./places.js";

const spot = { latitude: 50.087_451, longitude: 14.420_671 };

function collector() {
  const lines: string[] = [];
  return { lines, write: (line: string) => lines.push(line) };
}

describe("Conversation log", () => {
  it("writes what the User sends, with a shared location but never its coordinates", () => {
    const from = { id: 42, first_name: "Ann", is_bot: false };
    const chat = { id: 42, type: "private" as const, first_name: "Ann" };
    const message = { message_id: 1, date: 0, chat, from };

    expect(updateLine({ update_id: 1, message: { ...message, text: "menu of Lokál" } })).toBe(
      "→ Ann: menu of Lokál",
    );
    expect(updateLine({ update_id: 2, message: { ...message, location: spot } })).toBe(
      "→ Ann: 📍 shared a location",
    );
    expect(
      updateLine({
        update_id: 3,
        callback_query: { id: "1", from, chat_instance: "c", data: "named:cafe-1" },
      }),
    ).toBe("→ Ann tapped: named:cafe-1");
  });

  it("writes the bot's messages and edits with their buttons, and skips drafts and polling", () => {
    expect(
      apiCallLines("sendMessage", {
        text: "Which one?",
        reply_markup: { inline_keyboard: [[{ text: "Lokál", callback_data: "named:l-1" }]] },
      }),
    ).toEqual(["← Which one?", "   [Lokál → named:l-1]"]);
    expect(apiCallLines("editMessageText", { text: "Found it" })).toEqual(["← (edit) Found it"]);
    expect(apiCallLines("sendMessageDraft", { text: "💭 Thinking" })).toEqual([]);
    expect(apiCallLines("getUpdates", { offset: 1 })).toEqual([]);
  });

  it("writes Places searches without the User's coordinates", async () => {
    const { lines, write } = collector();
    const places = loggedPlaces(
      {
        nearby: async () => [],
        byName: async () => [{ id: "l-1", name: "Lokál", location: spot }],
        details: async (id) => ({ id, name: "Lokál" }),
        photo: async () => new Uint8Array(),
      } satisfies PlacesClient,
      write,
    );

    await places.nearby({ center: spot, radiusMeters: 25, languageCode: "en" });
    await places.byName({ query: "Lokál", near: spot, languageCode: "en" });

    expect(lines).toEqual([
      "   🗺 nearby search within 25 m: 0 found",
      '   🗺 text search "Lokál" near the held location: Lokál',
    ]);
    expect(lines.join("\n")).not.toContain("50.08");
  });

  it("writes the AI's tool calls and text", async () => {
    const { lines, write } = collector();
    const ai = loggedAi(
      {
        respond: async () => ({
          text: "Hi",
          toolCalls: [{ id: "1", name: "find_place", input: { place: "Lokál" } }],
        }),
        compact: async () => undefined,
      } satisfies AiProvider,
      write,
    );

    await ai.respond({ system: "", messages: [], tools: [] });

    expect(lines).toEqual(['   🤖 find_place {"place":"Lokál"}', "   🤖 says: Hi"]);
  });

  it("writes how many tokens came from the cache, so cache misses show up", async () => {
    const { lines, write } = collector();
    const ai = loggedAi(
      {
        respond: async () => ({
          text: "",
          toolCalls: [],
          usage: { inputTokens: 30, cacheReadTokens: 8000, cacheWriteTokens: 0, outputTokens: 90 },
        }),
        compact: async () => undefined,
      } satisfies AiProvider,
      write,
    );

    await ai.respond({ system: "", messages: [], tools: [] });

    expect(lines).toEqual([
      "   🤖 tokens: 30 in, 8000 read from cache, 0 written to cache, 90 out",
    ]);
  });
});
