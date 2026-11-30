import type { AiProvider } from "./ai-provider.js";
import type { FoodProfile } from "./food-profile.js";
import { escapeHtml } from "./html.js";
import { hasAllergens, type Menu, menuAsText, type MenuItem } from "./menu.js";
import { itemText } from "./menu-pages.js";
import { messagesFor } from "./messages.js";
import {
  RECOMMENDATION_TOOL,
  recommendationRequestText,
  recommendationSystemPrompt,
} from "./recommendation-prompt.js";

const MAX_PICKS = 5;
const MAX_TEXT_LENGTH = 300;

type Pick = { item: MenuItem; why: string };

export async function recommend({
  ai,
  profile,
  menu,
  wish,
  languageCode,
}: {
  ai: AiProvider;
  profile: FoodProfile;
  menu: Menu;
  wish: string;
  languageCode: string | null;
}): Promise<{ text: string }> {
  const response = await ai.respond({
    system: recommendationSystemPrompt(profile, languageCode),
    messages: [{ role: "user", content: recommendationRequestText(wish, menuAsText(menu)) }],
    tools: [RECOMMENDATION_TOOL],
  });
  const call = response.toolCalls.find((toolCall) => toolCall.name === RECOMMENDATION_TOOL.name);
  if (!call) throw new Error("The AI didn't return a Recommendation");
  const input = isRecord(call.input) ? call.input : {};
  const picks = picksOnMenu(input.picks, menu).slice(0, MAX_PICKS);
  const chosen = new Set(picks.map((pick) => pick.item));
  const greatToTry = picksOnMenu(input.greatToTry, menu).filter((pick) => !chosen.has(pick.item));
  const note = text(input.note);
  const messages = messagesFor(languageCode).menu;
  const pickTexts = (list: Pick[], icon: string) =>
    list.map((pick) => itemText(pick.item, messages, pick.why ? { icon, text: pick.why } : null));
  const blocks = [
    ...pickTexts(picks, "💡"),
    ...(greatToTry.length > 0
      ? [`<b>${messages.greatToTry}</b>`, ...pickTexts(greatToTry, "🎲")]
      : []),
    ...(note ? [`<i>${escapeHtml(note)}</i>`] : []),
  ];
  if (blocks.length === 0) return { text: messages.nothingSuits };
  const hasAllergies = (profile.allergies?.length ?? 0) > 0;
  return { text: [...blocks, ...(hasAllergies ? [messages.confirmWithStaff] : [])].join("\n\n") };
}

function picksOnMenu(value: unknown, menu: Menu): Pick[] {
  const byName = new Map(menu.items.map((item) => [normalized(item.name), item]));
  const picks = Array.isArray(value) ? value : [];
  return picks.flatMap((pick): Pick[] => {
    if (!isRecord(pick)) return [];
    const name = text(pick.name);
    const item = name ? byName.get(normalized(name)) : undefined;
    if (!item || hasAllergens(item)) return [];
    return [{ item, why: text(pick.why) ?? "" }];
  });
}

function normalized(name: string): string {
  return name.trim().toLocaleLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" || !/[\p{L}\p{N}]/u.test(value)) return undefined;
  const trimmed = value.trim();
  return trimmed.length > MAX_TEXT_LENGTH ? `${trimmed.slice(0, MAX_TEXT_LENGTH - 1)}…` : trimmed;
}
