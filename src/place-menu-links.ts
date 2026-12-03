import { eq, sql } from "drizzle-orm";
import type { Database } from "./database/client.js";
import {
  type AwaitedPlaceMenu,
  awaitedPlaceMenus,
  type PlaceMenuLink,
  placeMenuLinks,
} from "./database/schema.js";
import type { PlaceDetails, RememberedMenuSource } from "./places.js";

export async function findMenuLink(
  database: Database,
  googlePlaceId: string,
): Promise<PlaceMenuLink | undefined> {
  const [link] = await database
    .select()
    .from(placeMenuLinks)
    .where(eq(placeMenuLinks.googlePlaceId, googlePlaceId));
  return link;
}

export async function rememberMenuLink(
  database: Database,
  link: { googlePlaceId: string; placeName: string; url: string; menuSource: RememberedMenuSource },
): Promise<void> {
  await database
    .insert(placeMenuLinks)
    .values(link)
    .onConflictDoUpdate({
      target: placeMenuLinks.googlePlaceId,
      set: {
        placeName: link.placeName,
        url: link.url,
        menuSource: link.menuSource,
        updatedAt: sql`now()`,
      },
    });
}

export async function forgetMenuLink(database: Database, googlePlaceId: string): Promise<void> {
  await database.delete(placeMenuLinks).where(eq(placeMenuLinks.googlePlaceId, googlePlaceId));
}

export async function awaitMenuFor(
  database: Database,
  userId: number,
  place: PlaceDetails,
): Promise<void> {
  const values = {
    googlePlaceId: place.id,
    placeName: place.name,
    website: place.website ?? null,
  };
  await database
    .insert(awaitedPlaceMenus)
    .values({ userId, ...values })
    .onConflictDoUpdate({
      target: awaitedPlaceMenus.userId,
      set: { ...values, createdAt: sql`now()` },
    });
}

export async function takeAwaitedMenu(
  database: Database,
  userId: number,
): Promise<AwaitedPlaceMenu | undefined> {
  const [awaited] = await database
    .delete(awaitedPlaceMenus)
    .where(eq(awaitedPlaceMenus.userId, userId))
    .returning();
  return awaited;
}
