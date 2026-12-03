import { eq, sql } from "drizzle-orm";
import type { Database } from "./database/client.js";
import { type PlaceMenuLink, placeMenuLinks } from "./database/schema.js";
import type { PlaceMenuSource } from "./places.js";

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
  link: { googlePlaceId: string; placeName: string; url: string; menuSource: PlaceMenuSource },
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
