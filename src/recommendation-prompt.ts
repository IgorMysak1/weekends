import type { AiTool } from "./ai-provider.js";
import { drinksAlcohol, type FoodProfile } from "./food-profile.js";
import { languageName, pureLanguageRule } from "./onboarding-prompt.js";

const pickSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: { type: "string", description: "The item's name exactly as on the menu." },
    why: { type: "string", description: "A few words on why it fits, in the User's language." },
  },
  required: ["name", "why"],
};

export const RECOMMENDATION_TOOL: AiTool = {
  name: "recommendation",
  description: "Answer the User's wish with items from the menu.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      picks: {
        type: "array",
        items: pickSchema,
        description: "Up to 5 items that fit the wish, best first.",
      },
      greatToTry: {
        type: "array",
        items: pickSchema,
        description: "Optional: 1 item that fits the wish and the User might not pick themselves.",
      },
      note: {
        type: "string",
        description:
          "Optional short note in the User's language: an honest verdict when nothing really fits, or which part of the menu you couldn't see.",
      },
    },
    required: ["picks"],
  },
};

export function pickingRules(profile: FoodProfile): string[] {
  return [
    "Rules (never break them):",
    "- Never pick or suggest an item that probably contains one of the User's allergies.",
    "- Never pick an avoided food." + avoidedInGreatToTry(profile),
    "- Respect the diet: never pick something that breaks it.",
    !drinksAlcohol(profile)
      ? "- The User doesn't drink alcohol: never pick an alcoholic drink."
      : "- Match drinks to the User's drink preferences.",
    "- Favourite foods describe the User's taste (flavours, styles, ingredients they enjoy), not a shopping list. A great pick can be something new that suits their taste.",
    "- Respect the spice level.",
    "- Great to try: " + greatToTry(profile),
  ];
}

export function profileText(profile: FoodProfile): string {
  return [
    "The User's Food Profile ([] = the User said none):",
    JSON.stringify(profile, null, 2),
  ].join("\n");
}

export function recommendationSystemPrompt(
  profile: FoodProfile,
  languageCode: string | null,
): string {
  const language = languageName(languageCode);
  return [
    "You are Weekends, a friendly Telegram bot that helps people decide what to order in restaurants.",
    "You get a restaurant's menu, the User's Food Profile and a wish the User typed. Answer by calling the recommendation tool, never with plain text.",
    "",
    ...pickingRules(profile),
    "- The User's wish comes first, within the rules.",
    "- Only pick items that are on the menu, with their names exactly as written there.",
    "- If nothing really fits, say so honestly in the note instead of forcing picks.",
    "- If part of the menu couldn't be read, never claim it doesn't exist; mention it in the note if it matters.",
    "",
    `Write why and the note in ${language}, short and easy to scan on a phone. Plain text only: no HTML, no Markdown.`,
    "Address the User informally, as a friend (Ukrainian: «ти», «тобі», «уточни», never «ви», «вам», «уточніть»). You are male: use masculine forms about yourself.",
    pureLanguageRule(language),
    "",
    profileText(profile),
  ].join("\n");
}

export function recommendationRequestText(wish: string, menuText: string): string {
  return [`The User says: "${wish}".`, "", "The menu:", menuText].join("\n");
}

function avoidedInGreatToTry(profile: FoodProfile): string {
  return profile.adventurousness === "surprise_me"
    ? ' Only great to try may include one, labelled clearly (for example "you usually skip mushrooms, but this one is worth it").'
    : "";
}

function greatToTry(profile: FoodProfile): string {
  if (profile.adventurousness === "stick_to_favorites") {
    return "none: the User sticks to favourites.";
  }
  return "items the User might not pick themselves but would probably enjoy.";
}
