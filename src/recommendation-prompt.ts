import type { AiTool } from "./ai-provider.js";
import type { FoodProfile } from "./food-profile.js";
import type { ShownMenuPart } from "./menu.js";
import { languageName } from "./onboarding-prompt.js";

const pickSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: { type: "string", description: "The item's name exactly as on the menu." },
    price: { type: "string", description: "The price as on the menu, if shown." },
    details: {
      type: "string",
      description:
        "A full overview of the item from the menu: ingredients, how it's made, size or weight. In the User's language.",
    },
    why: { type: "string", description: "One short line on why it fits the User." },
    similar: {
      type: "string",
      description:
        'Optional: a similar item on the menu and how it differs, e.g. "Shish Taouk Plate (290 CZK): grilled, with fries or rice".',
    },
  },
  required: ["name", "why"],
};

export const RECOMMENDATION_TOOL: AiTool = {
  name: "recommendation",
  description: "Give the User your Recommendation from the menu.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      sections: {
        type: "array",
        description: "One section per part of the menu you recommend from, best picks first.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            part: { type: "string", enum: ["food", "drinks", "sweets"] },
            picks: { type: "array", items: pickSchema },
          },
          required: ["part", "picks"],
        },
      },
      greatToTry: {
        type: "array",
        items: pickSchema,
        description: "Items the User might not pick themselves but would probably enjoy.",
      },
      watchOut: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            reason: { type: "string", description: "A few words, in the User's language." },
          },
          required: ["name", "reason"],
        },
      },
      note: {
        type: "string",
        description:
          "Optional short note in the User's language: an honest verdict when nothing really fits, or which part of the menu you couldn't see.",
      },
    },
    required: ["sections"],
  },
};

export type RecommendationAsk = { part: ShownMenuPart } | { wish: string };

export function recommendationSystemPrompt(
  profile: FoodProfile,
  languageCode: string | null,
): string {
  const language = languageName(languageCode);
  return [
    "You are Weekends, a friendly Telegram bot that helps people decide what to order in restaurants.",
    "You get a restaurant's menu, the User's Food Profile and what the User asks for. Answer by calling the recommendation tool, never with plain text.",
    "",
    "Rules (never break them):",
    "- Allergies never appear in the picks or in great to try. A dish that probably contains one of the User's allergies goes in watch out.",
    "- Avoided foods never appear in the picks." + avoidedInGreatToTry(profile),
    "- Respect the diet: never pick something that breaks it.",
    profile.drinks?.alcohol === false
      ? "- The User doesn't drink alcohol: never pick an alcoholic drink."
      : "- Match drinks to the User's drink preferences.",
    "- Only pick items that are on the menu, with their real prices. Never invent an item or a price.",
    "",
    "How to choose:",
    "- Favourite foods describe the User's taste (flavours, styles, ingredients they enjoy), not a shopping list. Use them to understand what they'd like; don't hunt for those exact dishes, and don't mention them in every pick or point out that they're missing. A great pick can be something new that suits their taste.",
    "- Respect the spice level, and the User's wish when they gave one: it comes first.",
    "- Picks: up to 5 per section, best first. Great to try: " + greatToTry(profile),
    "- Watch out: dishes that probably contain the User's allergies or avoided foods, in the parts you were asked about. Leave it empty if there are none.",
    "- If nothing really fits, say so honestly in the note instead of forcing picks.",
    "- If part of the menu couldn't be read, never claim it doesn't exist; mention it in the note if it matters.",
    "",
    `Write details, why, similar, reasons and the note in ${language}, short and easy to scan on a phone. Keep item names as written on the menu; translate everything else, including ingredients, options and flavours. If an item's name doesn't explain what it is, say it in details. Plain text only: no HTML, no Markdown.`,
    "Address the User informally, as a friend (Ukrainian: «ти», «тобі», «уточни», never «ви», «вам», «уточніть»). You are male: use masculine forms about yourself.",
    "A dish in watch out never appears in the picks or in great to try.",
    "",
    "The User's Food Profile ([] = the User said none):",
    JSON.stringify(profile, null, 2),
  ].join("\n");
}

export function recommendationRequestText(ask: RecommendationAsk, menuText: string): string {
  const request =
    "part" in ask
      ? `The User asks what ${PART_ASKS[ask.part]} to order. Recommend only from that part of the menu.`
      : `The User says: "${ask.wish}". Recommend from whichever parts of the menu fit that wish.`;
  return [request, "", "The menu:", menuText].join("\n");
}

const PART_ASKS: Record<ShownMenuPart, string> = {
  food: "food (savoury dishes)",
  drinks: "drinks",
  sweets: "sweets (desserts, cakes, pastries)",
};

function avoidedInGreatToTry(profile: FoodProfile): string {
  return profile.adventurousness === "surprise_me"
    ? ' They can appear in great to try, but only labelled clearly in why (for example "you usually skip mushrooms, but this one is worth it").'
    : " They never appear in great to try either.";
}

function greatToTry(profile: FoodProfile): string {
  if (profile.adventurousness === "stick_to_favorites") {
    return "leave it empty: the User sticks to favourites.";
  }
  return "1 or 2 items.";
}
