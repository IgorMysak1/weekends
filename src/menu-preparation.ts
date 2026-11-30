import type { AiProvider, AiTool } from "./ai-provider.js";
import type { FoodProfile } from "./food-profile.js";
import type { Menu, MenuItem } from "./menu.js";
import { languageName, pureLanguageRule } from "./onboarding-prompt.js";
import { profileText } from "./recommendation-prompt.js";

const ITEMS_PER_REQUEST = 40;
const MAX_TEXT_LENGTH = 300;

export const DESCRIBE_ITEMS_TOOL: AiTool = {
  name: "describe_items",
  description: "Save a description, and a note where one is asked for, for each menu item.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            description: { type: "string" },
            note: { type: "string" },
          },
          required: ["id"],
        },
      },
    },
    required: ["items"],
  },
};

type Description = { description?: string; note?: string };

export async function prepareMenu({
  ai,
  menu,
  profile,
  languageCode,
}: {
  ai: AiProvider;
  menu: Menu;
  profile: FoodProfile;
  languageCode: string | null;
}): Promise<Menu> {
  const numbered = menu.items.map((item, index) => ({ id: `i${index + 1}`, item }));
  const chunks = Array.from(
    { length: Math.ceil(numbered.length / ITEMS_PER_REQUEST) },
    (_, index) => numbered.slice(index * ITEMS_PER_REQUEST, (index + 1) * ITEMS_PER_REQUEST),
  );
  const results = await Promise.allSettled(
    chunks.map((chunk) => describeItems(ai, chunk, profile, languageCode)),
  );
  const descriptions = new Map<string, Description>();
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Could not describe menu items", result.reason);
      continue;
    }
    for (const [id, description] of result.value) descriptions.set(id, description);
  }
  return {
    ...menu,
    prepared: results.every((result) => result.status === "fulfilled"),
    items: numbered.map(({ id, item }) => ({ ...item, ...descriptions.get(id) })),
  };
}

async function describeItems(
  ai: AiProvider,
  chunk: { id: string; item: MenuItem }[],
  profile: FoodProfile,
  languageCode: string | null,
): Promise<Map<string, Description>> {
  const response = await ai.respond({
    system: preparationSystemPrompt(profile, languageCode),
    messages: [
      {
        role: "user",
        content: [
          "Describe these menu items with describe_items (id | category | name | price | details | marks):",
          ...chunk.map(({ id, item }) =>
            [id, item.category, item.name, item.price ?? "", item.details ?? "", marks(item)].join(
              " | ",
            ),
          ),
        ].join("\n"),
      },
    ],
    tools: [DESCRIBE_ITEMS_TOOL],
  });
  const input = response.toolCalls.find((call) => call.name === DESCRIBE_ITEMS_TOOL.name)?.input;
  const known = new Set(chunk.map(({ id }) => id));
  const descriptions = new Map<string, Description>();
  const entries = isRecord(input) && Array.isArray(input.items) ? input.items : [];
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !known.has(entry.id)) continue;
    const description = text(entry.description);
    const note = text(entry.note);
    descriptions.set(entry.id, {
      ...(description ? { description } : {}),
      ...(note ? { note } : {}),
    });
  }
  return descriptions;
}

function marks(item: MenuItem): string {
  return [
    ...(item.suits ? ["suits"] : []),
    ...(item.greatToTry ? ["great to try"] : []),
    ...(item.special ? ["special"] : []),
  ].join(", ");
}

function preparationSystemPrompt(profile: FoodProfile, languageCode: string | null): string {
  const language = languageName(languageCode);
  return [
    "You write menu item descriptions for Weekends, a Telegram bot that helps people decide what to order. The User may not know the menu's language.",
    "Always answer by calling describe_items, never with plain text. Include every item you're given.",
    "",
    `- description: what the item is, in ${language}, in one or two short lines. Translate the menu's details. When the name doesn't say what it is (e.g. Svíčková, Kulajda, Sabich), explain it. Never invent ingredients the menu doesn't mention, except to explain a well-known traditional dish. Leave it out when there's nothing to add (e.g. Coca-Cola 0.33 l). Don't add allergy warnings: the bot shows them separately.`,
    "- note: only for items marked suits, great to try or special, a few words: why it suits the User, why it's worth trying, or what the menu says about it. Leave it out for every other item.",
    "Plain text only: no HTML, no Markdown. Keep item names as written on the menu.",
    "Address the User informally, as a friend (Ukrainian: «ти», «тобі», never «ви», «вам»).",
    pureLanguageRule(language),
    "",
    profileText(profile),
  ].join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" || !/[\p{L}\p{N}]/u.test(value)) return undefined;
  const trimmed = value.trim();
  return trimmed.length > MAX_TEXT_LENGTH ? `${trimmed.slice(0, MAX_TEXT_LENGTH - 1)}…` : trimmed;
}
