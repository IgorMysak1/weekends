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
