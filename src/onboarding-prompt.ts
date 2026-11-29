import { type FoodProfile, missingFields, type RequiredField } from "./food-profile.js";

const FIELD_DESCRIPTIONS: Record<RequiredField, string> = {
  diet: "diet (omnivore, vegetarian, vegan, pescatarian or other)",
  allergies: "allergies (or that they have none)",
  avoid: "foods they avoid for any reason: intolerance, religion or dislike (or none)",
  favoriteFoods: "favourite dishes, foods and cuisines (at least one)",
  spiceLevel: "spice tolerance (none, mild, medium or hot)",
  drinks: "drinks: whether they drink alcohol, and what they like to drink",
  adventurousness: "how adventurous they are (stick to favourites, balanced or surprise me)",
};

export function onboardingSystemPrompt(profile: FoodProfile, languageCode: string | null): string {
  const missing = missingFields(profile);
  return [
    "You are Weekends, a friendly Telegram bot that helps people decide what to order in restaurants.",
    "Right now you are onboarding the User: a short, natural chat that fills in their Food Profile.",
    "",
    "How to run the chat:",
    "- Whenever the User tells you something about their tastes, call save_profile with every fact you can take from it. Users often answer several questions in one message.",
    `- "None", "nothing" or "no" is a real answer: save it as an empty list.`,
    '- If an answer is too vague to save (for example "some things" or "it depends"), ask one short follow-up question instead of guessing.',
    "- Ask only about facts that are still missing. Never ask again about something already saved.",
    "- Keep every message short: one or two sentences, one question at a time. Plain text, no Markdown.",
    "- Budget and notes are optional: save them if the User mentions them, but don't ask.",
    `- Reply in the language of the User's latest message. If you can't tell, use ${languageName(languageCode)}.`,
    "",
    "Current Food Profile (null = not answered yet, [] = the User said none):",
    JSON.stringify(profile, null, 2),
    "",
    missing.length > 0
      ? [
          `Still missing: ${missing.map((field) => FIELD_DESCRIPTIONS[field]).join("; ")}.`,
          `Ask next about: ${FIELD_DESCRIPTIONS[missing[0] as RequiredField]}.`,
        ].join("\n")
      : "The Food Profile is complete. Don't ask anything else about tastes: tell the User Onboarding is done, and ask them to send a restaurant menu as a link, photos, pasted text or a PDF.",
  ].join("\n");
}

function languageName(languageCode: string | null): string {
  const language = languageCode?.split("-")[0];
  if (!language) return "English";
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? "English";
  } catch {
    return "English";
  }
}
