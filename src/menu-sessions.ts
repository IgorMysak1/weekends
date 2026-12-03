import { and, desc, eq, isNull, ne, or, sql } from "drizzle-orm";
import type { Database } from "./database/client.js";
import { type MenuSession, menuSessions } from "./database/schema.js";
import type { Menu } from "./menu.js";
import type { RememberedMenuSource } from "./places.js";

export type FoundOnline = { googlePlaceId: string; menuSource: RememberedMenuSource };

export type NewMenu =
  | { source: "url"; url: string; note?: string; foundOnline?: FoundOnline }
  | { source: "photos"; fileId: string; mediaGroupId?: string; note?: string }
  | { source: "mapsPhotos"; photoNames: string[]; googlePlaceId: string };

export async function saveMenu(
  database: Database,
  userId: number,
  menu: NewMenu,
  { pending }: { pending: boolean },
): Promise<MenuSession> {
  const mediaGroupId = menu.source === "photos" ? (menu.mediaGroupId ?? null) : null;
  return database.transaction(async (transaction) => {
    await transaction
      .update(menuSessions)
      .set({ status: "closed", pending: false, updatedAt: sql`now()` })
      .where(
        and(
          eq(menuSessions.userId, userId),
          eq(menuSessions.status, "active"),
          mediaGroupId === null
            ? undefined
            : or(isNull(menuSessions.mediaGroupId), ne(menuSessions.mediaGroupId, mediaGroupId)),
        ),
      );
    const values = {
      userId,
      mediaGroupId,
      pending,
      ...sessionValues(menu),
    };
    const [session] = await (mediaGroupId === null
      ? transaction.insert(menuSessions).values(values).returning()
      : transaction
          .insert(menuSessions)
          .values(values)
          .onConflictDoUpdate({
            target: [menuSessions.userId, menuSessions.mediaGroupId],
            set: {
              fileIds: sql`array_append(${menuSessions.fileIds}, ${values.fileIds[0]})`,
              note: sql`coalesce(${menuSessions.note}, excluded.note)`,
              updatedAt: sql`now()`,
            },
          })
          .returning());
    if (!session) throw new Error(`Could not save a Menu for User ${userId}`);
    return session;
  });
}

function sessionValues(menu: NewMenu) {
  switch (menu.source) {
    case "url": {
      return {
        source: "url" as const,
        url: menu.url,
        fileIds: [],
        note: menu.note ?? null,
        ...(menu.foundOnline ? { ...menu.foundOnline, sourceUrl: menu.url } : {}),
      };
    }
    case "photos": {
      return { source: "photos" as const, fileIds: [menu.fileId], note: menu.note ?? null };
    }
    case "mapsPhotos": {
      return {
        source: "photos" as const,
        fileIds: menu.photoNames,
        googlePlaceId: menu.googlePlaceId,
        menuSource: "google_maps_photos" as const,
      };
    }
  }
}

export async function findMenuSession(
  database: Database,
  sessionId: number,
): Promise<MenuSession | undefined> {
  const [session] = await database
    .select()
    .from(menuSessions)
    .where(eq(menuSessions.id, sessionId));
  return session;
}

export async function findActiveMenuSession(
  database: Database,
  userId: number,
): Promise<MenuSession | undefined> {
  const [session] = await database
    .select()
    .from(menuSessions)
    .where(and(eq(menuSessions.userId, userId), eq(menuSessions.status, "active")))
    .orderBy(desc(menuSessions.id))
    .limit(1);
  return session;
}

export async function markMenuAnswered(
  database: Database,
  sessionId: number,
  menu?: Menu,
): Promise<void> {
  await database
    .update(menuSessions)
    .set({ pending: false, ...(menu ? { menu } : {}), updatedAt: sql`now()` })
    .where(eq(menuSessions.id, sessionId));
}
