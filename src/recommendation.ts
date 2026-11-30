import type { AiProvider } from "./ai-provider.js";
import { isRecord, list, shortText } from "./ai-values.js";
import { drinksAlcohol, type FoodProfile, hasAllergies } from "./food-profile.js";
import { escapeHtml } from "./html.js";
import { hasAllergens, hasAvoidedFoods, type Menu, menuAsText, type MenuItem } from "./menu.js";
import { itemText } from "./menu-pages.js";
import { messagesFor } from "./messages.js";
import {
  RECOMMENDATION_TOOL,
  recommendationRequestText,
  recommendationSystemPrompt,
} from "./recommendation-prompt.js";

const MAX_PICKS = 5;
const MAX_GREAT_TO_TRY = 1;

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
  const picks = picksOnMenu(input.picks, menu, profile)
    .filter((pick) => !hasAvoidedFoods(pick.item))
    .slice(0, MAX_PICKS);
  const chosen = new Set(picks.map((pick) => pick.item));
  const greatToTry =
    profile.adventurousness === "stick_to_favorites"
      ? []
      : picksOnMenu(input.greatToTry, menu, profile)
          .filter((pick) => !chosen.has(pick.item))
          .filter(
            (pick) => !hasAvoidedFoods(pick.item) || profile.adventurousness === "surprise_me",
          )
          .slice(0, MAX_GREAT_TO_TRY);
  const note = shortText(input.note);
  const messages = messagesFor(languageCode).menu;
  const pickTexts = (chosenPicks: Pick[], icon: string) =>
    chosenPicks.map((pick) =>
      itemText(pick.item, messages, pick.why ? { icon, text: pick.why } : null),
    );
  const blocks = [
    ...pickTexts(picks, "💡"),
    ...(greatToTry.length > 0
      ? [`<b>${messages.greatToTry}</b>`, ...pickTexts(greatToTry, "🎲")]
      : []),
    ...(note ? [`<i>${escapeHtml(note)}</i>`] : []),
  ];
  if (blocks.length === 0) return { text: messages.nothingSuits };
  return {
    text: [...blocks, ...(hasAllergies(profile) ? [messages.confirmWithStaff] : [])].join("\n\n"),
  };
}

function picksOnMenu(value: unknown, menu: Menu, profile: FoodProfile): Pick[] {
  const byName = new Map(menu.items.map((item) => [normalized(item.name), item]));
  return list(value).flatMap((pick): Pick[] => {
    if (!isRecord(pick)) return [];
    const name = shortText(pick.name);
    const item = name ? byName.get(normalized(name)) : undefined;
    if (!item || hasAllergens(item) || (item.alcoholic && !drinksAlcohol(profile))) return [];
    return [{ item, why: shortText(pick.why) ?? "" }];
  });
}

function normalized(name: string): string {
  return name.trim().toLocaleLowerCase();
}
