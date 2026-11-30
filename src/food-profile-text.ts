import { type FoodProfile, missingFields, type NextQuestions } from "./food-profile.js";
import { escapeHtml } from "./html.js";
import { FIELD_ICONS, messagesFor } from "./messages.js";

export function foodProfileText(profile: FoodProfile, languageCode: string | null): string {
  const messages = messagesFor(languageCode).foodProfile;
  const missing = missingFields(profile);
  if (missing.length > 0) {
    return [
      messages.incompleteHeading,
      ...missing.map((field) => `• ${FIELD_ICONS[field]} ${messages.fields[field]}`),
    ].join("\n");
  }
  return [
    messages.heading,
    "",
    ...foodProfileLines(profile, languageCode),
    "",
    messages.footer,
  ].join("\n");
}

export function foodProfileSummary(profile: FoodProfile, languageCode: string | null): string {
  const messages = messagesFor(languageCode).onboarding;
  return [
    messages.summaryHeading,
    "",
    ...foodProfileLines(profile, languageCode),
    "",
    messages.summaryFooter,
  ].join("\n");
}

export function questionsText(next: NextQuestions, languageCode: string | null): string {
  const messages = messagesFor(languageCode).onboarding;
  const questions = next.fields.map((field) => messages.questions[field]);
  const numbered =
    questions.length > 1
      ? questions.map((question, index) => `${index + 1}. ${question}`)
      : questions;
  return [
    messages.groupHeadings[next.group],
    "",
    numbered.join("\n"),
    ...(next.group === "drinks" ? ["", messages.optionalExtras] : []),
    ...(questions.length > 1 ? ["", messages.answerTogetherHint] : []),
  ].join("\n");
}

function foodProfileLines(profile: FoodProfile, languageCode: string | null): string[] {
  const messages = messagesFor(languageCode).foodProfile;
  const formatList = (items: string[] | null) => (items?.length ? items.join(", ") : messages.none);
  const values: [keyof typeof FIELD_ICONS, string | null][] = [
    [
      "diet",
      profile.diet &&
        messages.diets[profile.diet] +
          (profile.diet === "other" && profile.dietNote ? ` (${profile.dietNote})` : ""),
    ],
    ["allergies", formatList(profile.allergies)],
    ["avoid", formatList(profile.avoid)],
    ["favoriteFoods", formatList(profile.favoriteFoods)],
    ["spiceLevel", profile.spiceLevel && messages.spiceLevels[profile.spiceLevel]],
    [
      "drinks",
      profile.drinks &&
        [profile.drinks.alcohol ? messages.alcohol : messages.noAlcohol, profile.drinks.preferences]
          .filter(Boolean)
          .join(", "),
    ],
    [
      "adventurousness",
      profile.adventurousness && messages.adventurousness[profile.adventurousness],
    ],
    ["budget", profile.budget],
    ["notes", profile.notes],
  ];
  return values
    .filter(([, value]) => value)
    .map(
      ([field, value]) =>
        `${FIELD_ICONS[field]} <b>${messages.fields[field]}:</b> ${escapeHtml(value ?? "")}`,
    );
}
