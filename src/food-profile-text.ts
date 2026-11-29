import { type FoodProfile, missingFields } from "./food-profile.js";
import { messagesFor } from "./messages.js";

export function foodProfileText(profile: FoodProfile, languageCode: string | null): string {
  const messages = messagesFor(languageCode).foodProfile;
  const missing = missingFields(profile);
  if (missing.length > 0) {
    return [
      messages.incompleteHeading,
      ...missing.map((field) => `• ${messages.fields[field]}`),
    ].join("\n");
  }

  const formatList = (items: string[] | null) => (items?.length ? items.join(", ") : messages.none);
  const lines: [string, string | null][] = [
    [
      messages.fields.diet,
      profile.diet &&
        messages.diets[profile.diet] +
          (profile.diet === "other" && profile.dietNote ? ` (${profile.dietNote})` : ""),
    ],
    [messages.fields.allergies, formatList(profile.allergies)],
    [messages.fields.avoid, formatList(profile.avoid)],
    [messages.fields.favoriteFoods, formatList(profile.favoriteFoods)],
    [messages.fields.spiceLevel, profile.spiceLevel && messages.spiceLevels[profile.spiceLevel]],
    [
      messages.fields.drinks,
      profile.drinks &&
        [profile.drinks.alcohol ? messages.alcohol : messages.noAlcohol, profile.drinks.preferences]
          .filter(Boolean)
          .join(", "),
    ],
    [
      messages.fields.adventurousness,
      profile.adventurousness && messages.adventurousness[profile.adventurousness],
    ],
    [messages.fields.budget, profile.budget],
    [messages.fields.notes, profile.notes],
  ];
  return [
    messages.heading,
    "",
    ...lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
  ].join("\n");
}
