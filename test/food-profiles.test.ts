import { describe, expect, it } from "vitest";
import { EMPTY_FOOD_PROFILE } from "../src/food-profile.js";
import { findFoodProfile, updateFoodProfile } from "../src/food-profile-store.js";
import { findOrCreateUser } from "../src/users.js";
import { testDatabase } from "./database.js";
import { ann } from "./harness.js";

async function annId() {
  const user = await findOrCreateUser(testDatabase(), { ...ann, is_bot: false });
  return user.id;
}

describe("Food Profile store", () => {
  it("gives a User who never answered anything an empty Food Profile", async () => {
    expect(await findFoodProfile(testDatabase(), await annId())).toEqual(EMPTY_FOOD_PROFILE);
  });

  it("keeps explicit none apart from not answered", async () => {
    const userId = await annId();

    await updateFoodProfile(testDatabase(), userId, { allergies: [] });

    expect(await findFoodProfile(testDatabase(), userId)).toEqual({
      ...EMPTY_FOOD_PROFILE,
      allergies: [],
    });
  });

  it("updates only the fields a partial update includes", async () => {
    const userId = await annId();
    await updateFoodProfile(testDatabase(), userId, {
      diet: "vegetarian",
      favoriteFoods: ["ramen"],
      drinks: { alcohol: true, preferences: "red wine" },
    });

    const merged = await updateFoodProfile(testDatabase(), userId, {
      diet: "vegan",
      spiceLevel: "mild",
    });

    const expected = {
      ...EMPTY_FOOD_PROFILE,
      diet: "vegan",
      favoriteFoods: ["ramen"],
      drinks: { alcohol: true, preferences: "red wine" },
      spiceLevel: "mild",
    };
    expect(merged).toEqual(expected);
    expect(await findFoodProfile(testDatabase(), userId)).toEqual(expected);
  });
});
