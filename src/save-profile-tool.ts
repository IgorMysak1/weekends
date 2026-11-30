import type { AiTool } from "./ai-provider.js";
import { ADVENTUROUSNESS_LEVELS, DIETS, type FoodProfile, SPICE_LEVELS } from "./food-profile.js";
import type { FoodProfileChanges } from "./food-profile-store.js";

const stringList = (description: string) => ({
  type: "array",
  items: { type: "string" },
  description,
});

export const SAVE_PROFILE_TOOL: AiTool = {
  name: "save_profile",
  description:
    'Save facts the User just told you into their Food Profile. Include only the fields the User answered; fields you leave out stay unchanged. Lists replace the stored list, so send the full updated list. An empty list means the User explicitly said none. Items are short neutral labels, no commentary and never about the User in the third person; keep details and exceptions in brief parentheses, e.g. "seafood (except sushi and red fish)" or "peanuts".',
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      diet: { type: "string", enum: DIETS },
      dietNote: {
        type: "string",
        description: "What the diet is, when diet is other (for example: no red meat).",
      },
      allergies: stringList(
        'Foods the User is allergic to, as precisely as they said (e.g. "peanuts", "peanuts"). Empty list: no allergies.',
      ),
      avoid: stringList(
        'Foods the User avoids (intolerances, religion, dislikes), with any exceptions, e.g. "seafood (except sushi and red fish)". Empty list: avoids nothing.',
      ),
      favoriteFoods: stringList("Favourite dishes, foods and cuisines."),
      spiceLevel: { type: "string", enum: SPICE_LEVELS },
      drinks: {
        type: "object",
        additionalProperties: false,
        properties: {
          alcohol: { type: "boolean", description: "Whether the User drinks alcohol." },
          preferences: {
            type: ["string", "null"],
            description: "Drinks the User likes, if they said.",
          },
        },
        required: ["alcohol"],
      },
      adventurousness: {
        type: "string",
        enum: ADVENTUROUSNESS_LEVELS,
        description:
          "stick_to_favorites: only familiar food; balanced: mostly familiar, sometimes new; surprise_me: loves trying new things.",
      },
      budget: { type: "string", description: "Optional budget, in the User's words." },
      notes: { type: "string", description: "Optional other notes about the User's tastes." },
      needsClarification: {
        type: "boolean",
        description:
          "true when something the User said is still unclear and your message asks a follow-up about it. Onboarding can't finish while this is true. Leave it out (or false) once everything is clear.",
      },
    },
  },
};

export type ParsedChanges = {
  changes: FoodProfileChanges;
  needsClarification: boolean;
  problems: string[];
};

export function parseSaveProfileInput(input: unknown): ParsedChanges {
  const changes: FoodProfileChanges = {};
  const problems: string[] = [];
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { changes, needsClarification: false, problems: ["The input must be an object."] };
  }

  const { needsClarification, ...fields } = input as Record<string, unknown>;
  for (const [field, value] of Object.entries(fields)) {
    const parsed = parseField(field, value);
    if (parsed === undefined) problems.push(`Ignored an invalid value for ${field}.`);
    else Object.assign(changes, { [field]: parsed });
  }
  return { changes, needsClarification: needsClarification === true, problems };
}

function parseField(field: string, value: unknown): FoodProfile[keyof FoodProfile] | undefined {
  switch (field) {
    case "diet": {
      return oneOf(DIETS, value);
    }
    case "spiceLevel": {
      return oneOf(SPICE_LEVELS, value);
    }
    case "adventurousness": {
      return oneOf(ADVENTUROUSNESS_LEVELS, value);
    }
    case "allergies":
    case "avoid":
    case "favoriteFoods": {
      return stringArray(value);
    }
    case "dietNote":
    case "budget":
    case "notes": {
      return typeof value === "string" && value.trim() ? value.trim() : undefined;
    }
    case "drinks": {
      return drinks(value);
    }
    default: {
      return undefined;
    }
  }
}

function oneOf<const Values extends readonly string[]>(
  values: Values,
  value: unknown,
): Values[number] | undefined {
  return values.find((candidate) => candidate === value);
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return undefined;
  return value.map((item) => item.trim()).filter(Boolean);
}

function drinks(value: unknown): FoodProfile["drinks"] | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { alcohol, preferences } = value as Record<string, unknown>;
  if (typeof alcohol !== "boolean") return undefined;
  const text = typeof preferences === "string" && preferences.trim() ? preferences.trim() : null;
  return { alcohol, preferences: text };
}
