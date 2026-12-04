import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { updateFoodProfile } from "../src/food-profile-store.js";
import { rememberMenuLink } from "../src/place-menu-links.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { describesItems, readsMenu, says, scriptedAi } from "./fake-ai.js";
import {
  ann,
  buttonTapUpdate,
  commandUpdate,
  createTestBot,
  photoUpdate,
  sentTexts,
  textUpdate,
  voiceUpdate,
} from "./harness.js";
import { hears } from "./fake-transcriber.js";

const englishAnn = { ...ann, language_code: "en" };
const ukrainianBob = { id: 77, first_name: "Bob", language_code: "uk" };

const warning =
  "You haven't used the bot for a month. If you don't write within 7 days, we'll delete your food profile and our conversation.";

async function givenAnnsFoodProfile() {
  const user = await findOrCreateUser(testDatabase(), { ...englishAnn, is_bot: false });
  await updateFoodProfile(testDatabase(), user.id, {
    diet: "omnivore",
    allergies: [],
    avoid: [],
    favoriteFoods: ["soup"],
    spiceLevel: "mild",
    drinks: { alcohol: false, preferences: "tea" },
    adventurousness: "balanced",
  });
}

async function silentFor(days: number, telegramId = englishAnn.id) {
  await testDatabase().execute(
    sql`update users set last_activity_at = now() - make_interval(days => ${days}) where telegram_id = ${telegramId}`,
  );
}

async function warnedDaysAgo(days: number, telegramId = englishAnn.id) {
  await testDatabase().execute(
    sql`update users set warned_at = now() - make_interval(days => ${days}) where telegram_id = ${telegramId}`,
  );
}

async function usersLeft() {
  const rows = await testDatabase().execute<{ telegram_id: number }>(
    sql`select telegram_id from users order by telegram_id`,
  );
  return rows.map((row) => Number(row.telegram_id));
}

function warningsSent(bot: ReturnType<typeof createTestBot>) {
  return bot.calls.filter(
    (call) => call.method === "sendMessage" && String(call.payload.text).includes("7 "),
  );
}

function menu(name: string) {
  return readsMenu({
    place: { name },
    categories: [{ name: "Soups", part: "food", items: [{ name: "Soup", price: "5 €" }] }],
  });
}

describe("The inactivity sweep", () => {
  it("warns a User who has been silent for 30 days, in their language, with no buttons", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("Hi"), says("Привіт")) });
    await bot.sendUpdate(textUpdate("Hi", englishAnn));
    await bot.sendUpdate(textUpdate("Привіт", ukrainianBob));
    await silentFor(30);
    await silentFor(31, ukrainianBob.id);
    bot.calls.length = 0;

    await bot.sweep();

    expect(bot.calls.map((call) => [call.payload.chat_id, call.payload.text])).toEqual([
      [englishAnn.id, warning],
      [
        ukrainianBob.id,
        "Ти вже місяць не користуєшся ботом. Якщо не напишеш протягом 7 днів, ми видалимо твій харчовий профіль і нашу розмову.",
      ],
    ]);
    expect(bot.calls[0]?.payload.reply_markup).toBeUndefined();
  });

  it("doesn't warn a User who was active within the last 30 days", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("Hi")) });
    await bot.sendUpdate(textUpdate("Hi", englishAnn));
    await silentFor(29);
    bot.calls.length = 0;

    await bot.sweep();

    expect(bot.calls).toEqual([]);
  });

  it("warns only once", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("Hi")) });
    await bot.sendUpdate(textUpdate("Hi", englishAnn));
    await silentFor(30);

    await bot.sweep();
    await bot.sweep();

    expect(warningsSent(bot)).toHaveLength(1);
  });

  it("doesn't record the warning in the Conversation", async () => {
    const ai = scriptedAi(says("Hi"), says("Welcome back"));
    const bot = createTestBot({ ai });
    await bot.sendUpdate(textUpdate("Hi", englishAnn));
    await silentFor(30);
    await bot.sweep();

    await bot.sendUpdate(textUpdate("I'm back", englishAnn));

    const said = JSON.stringify(ai.requests.at(-1)?.messages);
    expect(said).not.toContain("7 days");
  });

  it("deletes everything about a User who stayed silent for 7 days after the warning, but keeps the Places' menu links", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(menu("Luchano"), describesItems([]));
    const bot = createTestBot({ ai });
    await bot.sendUpdate(photoUpdate(englishAnn));
    await bot.settle();
    await rememberMenuLink(testDatabase(), {
      googlePlaceId: "luchano-1",
      placeName: "Luchano",
      url: "https://luchano.example.com/menu",
      menuSource: "own_website",
    });
    await silentFor(37);
    await warnedDaysAgo(7);

    await bot.sweep();

    expect(await usersLeft()).toEqual([]);
    const left = await testDatabase().execute(
      sql`select (select count(*) from food_profiles)::int as profiles, (select count(*) from conversation_entries)::int as entries, (select count(*) from menu_sessions)::int as sessions`,
    );
    expect(left).toEqual([{ profiles: 0, entries: 0, sessions: 0 }]);
    const links = await testDatabase().execute(sql`select place_name from place_menu_links`);
    expect(links).toEqual([{ place_name: "Luchano" }]);
  });

  it("deletes the User even when the warning couldn't be delivered", async () => {
    await createTestBot({ ai: scriptedAi(says("Hi")) }).sendUpdate(textUpdate("Hi", englishAnn));
    const bot = createTestBot({ blockedChats: [englishAnn.id] });
    await silentFor(30);
    await bot.sweep();
    await silentFor(37);
    await warnedDaysAgo(7);

    await bot.sweep();

    expect(await usersLeft()).toEqual([]);
  });

  it("keeps a warned User who hasn't been silent for 7 more days yet", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("Hi")) });
    await bot.sendUpdate(textUpdate("Hi", englishAnn));
    await silentFor(36);
    await warnedDaysAgo(6);

    await bot.sweep();

    expect(await usersLeft()).toEqual([englishAnn.id]);
  });

  it.each([
    ["a message", textUpdate("Still here", englishAnn)],
    ["a voice message", voiceUpdate(englishAnn)],
    ["a button tap", buttonTapUpdate("reset:cancel", englishAnn)],
    ["a command", commandUpdate("profile", englishAnn)],
  ])(
    "keeps the data of a warned User after %s, and starts the 30 days again",
    async (_, update) => {
      const ai = scriptedAi(says("Hi"), says("Still here 👋"));
      const bot = createTestBot({ ai, transcriber: hears({ "voice-file": "Still here" }) });
      await bot.sendUpdate(textUpdate("Hi", englishAnn));
      await silentFor(30);
      await bot.sweep();

      await bot.sendUpdate(update);
      await testDatabase().execute(
        sql`update users set last_activity_at = now() - interval '8 days'`,
      );
      await bot.sweep();

      expect(await usersLeft()).toEqual([englishAnn.id]);
      expect(warningsSent(bot)).toHaveLength(1);
    },
  );

  it("doesn't count blocking the bot as activity", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("Hi")) });
    await bot.sendUpdate(textUpdate("Hi", englishAnn));
    await silentFor(37);
    await warnedDaysAgo(7);

    await bot.sendUpdate({
      my_chat_member: {
        chat: { id: englishAnn.id, type: "private", first_name: englishAnn.first_name },
        from: { ...englishAnn, is_bot: false },
        date: Math.floor(Date.now() / 1000),
        old_chat_member: { status: "member", user: { id: 1, is_bot: true, first_name: "W" } },
        new_chat_member: {
          status: "kicked",
          until_date: 0,
          user: { id: 1, is_bot: true, first_name: "W" },
        },
      },
    });
    await bot.sweep();

    expect(await usersLeft()).toEqual([]);
  });

  it("starts Onboarding from zero for a User whose data was deleted", async () => {
    const bot = createTestBot({ ai: scriptedAi(says("Hi")) });
    await bot.sendUpdate(textUpdate("Hi", englishAnn));
    await silentFor(37);
    await warnedDaysAgo(7);
    await bot.sweep();
    bot.calls.length = 0;

    await bot.sendUpdate(commandUpdate("start", englishAnn));

    expect(sentTexts(bot).at(-1)).toMatch(/Let's start with what you eat/);
  });

  it("deletes Conversation messages older than 30 days", async () => {
    const ai = scriptedAi(says("Ramen is a noodle soup"), says("Hi again"));
    const bot = createTestBot({ ai });
    await bot.sendUpdate(textUpdate("What is ramen?", englishAnn));
    await testDatabase().execute(
      sql`update conversation_entries set created_at = now() - interval '31 days'`,
    );

    await bot.sweep();
    await bot.sendUpdate(textUpdate("Hello", englishAnn));

    expect(JSON.stringify(ai.requests.at(-1)?.messages)).not.toContain("ramen");
  });

  it("deletes the content of closed Menus older than 24 hours, but keeps the current one", async () => {
    await givenAnnsFoodProfile();
    const ai = scriptedAi(menu("Luchano"), describesItems([]), menu("Oasis"), describesItems([]));
    const bot = createTestBot({ ai });
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "first" }));
    await bot.settle();
    await bot.sendUpdate(photoUpdate(englishAnn, { fileId: "second" }));
    await bot.settle();
    await testDatabase().execute(
      sql`update menu_sessions set created_at = now() - interval '25 hours'`,
    );

    await bot.sweep();

    const rows = await testDatabase().execute<{ place_name: string; has_menu: boolean }>(
      sql`select place_name, menu is not null as has_menu from menu_sessions order by id`,
    );
    expect(rows).toEqual([
      { place_name: "Luchano", has_menu: false },
      { place_name: "Oasis", has_menu: true },
    ]);
  });
});
