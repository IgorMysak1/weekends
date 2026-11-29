import { describe, expect, it } from "vitest";
import { EMPTY_FOOD_PROFILE, missingFields } from "./food-profile.js";

describe("missingFields", () => {
  it("reports all 7 required fields missing for an empty Food Profile", () => {
    expect(missingFields(EMPTY_FOOD_PROFILE)).toEqual([
      "diet",
      "allergies",
      "avoid",
      "favoriteFoods",
      "spiceLevel",
      "drinks",
      "adventurousness",
    ]);
  });

  it("counts allergies answered as none as answered", () => {
    expect(missingFields({ ...EMPTY_FOOD_PROFILE, allergies: [] })).not.toContain("allergies");
  });

  it("counts avoided foods answered as none as answered", () => {
    expect(missingFields({ ...EMPTY_FOOD_PROFILE, avoid: [] })).not.toContain("avoid");
  });

  it("counts favourite foods with no items as missing", () => {
    expect(missingFields({ ...EMPTY_FOOD_PROFILE, favoriteFoods: [] })).toContain("favoriteFoods");
  });

  it("reports nothing missing once every required fact is answered", () => {
    expect(
      missingFields({
        ...EMPTY_FOOD_PROFILE,
        diet: "vegan",
        allergies: ["peanuts"],
        avoid: [],
        favoriteFoods: ["pad thai"],
        spiceLevel: "hot",
        drinks: { alcohol: false, preferences: null },
        adventurousness: "balanced",
      }),
    ).toEqual([]);
  });
});
