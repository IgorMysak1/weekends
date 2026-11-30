export const DIETS = ["omnivore", "vegetarian", "vegan", "pescatarian", "other"] as const;
export const SPICE_LEVELS = ["none", "mild", "medium", "hot"] as const;
export const ADVENTUROUSNESS_LEVELS = ["stick_to_favorites", "balanced", "surprise_me"] as const;

export type Diet = (typeof DIETS)[number];
export type SpiceLevel = (typeof SPICE_LEVELS)[number];
export type Adventurousness = (typeof ADVENTUROUSNESS_LEVELS)[number];
export type Drinks = { alcohol: boolean; preferences: string | null };

export type FoodProfile = {
  diet: Diet | null;
  dietNote: string | null;
  allergies: string[] | null;
  avoid: string[] | null;
  favoriteFoods: string[] | null;
  spiceLevel: SpiceLevel | null;
  drinks: Drinks | null;
  adventurousness: Adventurousness | null;
  budget: string | null;
  notes: string | null;
};

export const EMPTY_FOOD_PROFILE: FoodProfile = {
  diet: null,
  dietNote: null,
  allergies: null,
  avoid: null,
  favoriteFoods: null,
  spiceLevel: null,
  drinks: null,
  adventurousness: null,
  budget: null,
  notes: null,
};

export const REQUIRED_FIELDS = [
  "diet",
  "allergies",
  "avoid",
  "favoriteFoods",
  "spiceLevel",
  "drinks",
  "adventurousness",
] as const;

export type RequiredField = (typeof REQUIRED_FIELDS)[number];

export function missingFields(profile: FoodProfile): RequiredField[] {
  return REQUIRED_FIELDS.filter((field) => !isAnswered(profile, field));
}

export function isComplete(profile: FoodProfile): boolean {
  return missingFields(profile).length === 0;
}

function isAnswered(profile: FoodProfile, field: RequiredField): boolean {
  if (field === "favoriteFoods") return (profile.favoriteFoods?.length ?? 0) > 0;
  return profile[field] !== null;
}

export const QUESTION_GROUPS = {
  restrictions: ["diet", "allergies", "avoid"],
  tastes: ["favoriteFoods", "spiceLevel", "adventurousness"],
  drinks: ["drinks"],
} as const satisfies Record<string, readonly RequiredField[]>;

export type QuestionGroup = keyof typeof QUESTION_GROUPS;

export type NextQuestions = { group: QuestionGroup; fields: RequiredField[] };

export function nextQuestions(profile: FoodProfile): NextQuestions | null {
  const missing = missingFields(profile);
  for (const [group, fields] of Object.entries(QUESTION_GROUPS)) {
    const missingInGroup = fields.filter((field) => missing.includes(field));
    if (missingInGroup.length > 0) {
      return { group: group as QuestionGroup, fields: missingInGroup };
    }
  }
  return null;
}

export function profileFingerprint(profile: FoodProfile): string {
  return JSON.stringify(profile);
}

export function hasAllergies(profile: FoodProfile): boolean {
  return (profile.allergies?.length ?? 0) > 0;
}

export function drinksAlcohol(profile: FoodProfile): boolean {
  return profile.drinks?.alcohol !== false;
}
