import { eq, sql } from "drizzle-orm";
import type { Database } from "./database/client.js";
import { foodProfiles } from "./database/schema.js";
import { EMPTY_FOOD_PROFILE, type FoodProfile } from "./food-profile.js";

export type FoodProfileChanges = Partial<FoodProfile>;

export async function findFoodProfile(database: Database, userId: number): Promise<FoodProfile> {
  const [row] = await database.select().from(foodProfiles).where(eq(foodProfiles.userId, userId));
  return row ? toFoodProfile(row) : EMPTY_FOOD_PROFILE;
}

export async function updateFoodProfile(
  database: Database,
  userId: number,
  changes: FoodProfileChanges,
): Promise<FoodProfile> {
  const [row] = await database
    .insert(foodProfiles)
    .values({ userId, ...changes })
    .onConflictDoUpdate({
      target: foodProfiles.userId,
      set: { ...changes, updatedAt: sql`now()` },
    })
    .returning();
  if (!row) throw new Error(`Could not save the Food Profile of User ${userId}`);
  return toFoodProfile(row);
}

export async function resetFoodProfile(database: Database, userId: number): Promise<void> {
  await database.delete(foodProfiles).where(eq(foodProfiles.userId, userId));
}

function toFoodProfile(row: typeof foodProfiles.$inferSelect): FoodProfile {
  const profile = { ...EMPTY_FOOD_PROFILE };
  for (const field of Object.keys(EMPTY_FOOD_PROFILE) as (keyof FoodProfile)[]) {
    Object.assign(profile, { [field]: row[field] });
  }
  return profile;
}
