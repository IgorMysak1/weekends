import { and, desc, eq, gt, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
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
    .set({
      pending: false,
      ...(menu ? { menu, placeName: menu.place.name ?? null } : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(menuSessions.id, sessionId));
}

const MENU_CONTENT_KEPT = sql`now() - interval '24 hours'`;

export async function forgetMenuSessions(database: Database, userId: number): Promise<void> {
  await database.delete(menuSessions).where(eq(menuSessions.userId, userId));
}

export async function findEarlierMenuSession(
  database: Database,
  userId: number,
  placeName: string,
): Promise<MenuSession | undefined> {
  const wanted = comparable(placeName);
  const sessions = await database
    .select()
    .from(menuSessions)
    .where(and(eq(menuSessions.userId, userId), isNotNull(menuSessions.placeName)))
    .orderBy(desc(menuSessions.id));
  return sessions.find((session) => {
    const name = comparable(session.placeName ?? "");
    return name.length > 0 && (name.includes(wanted) || wanted.includes(name));
  });
}

export async function reopenMenuSession(
  database: Database,
  session: MenuSession,
): Promise<{ session: MenuSession; fresh: boolean }> {
  return database.transaction(async (transaction) => {
    await transaction
      .update(menuSessions)
      .set({ status: "closed", pending: false, updatedAt: sql`now()` })
      .where(and(eq(menuSessions.userId, session.userId), eq(menuSessions.status, "active")));
    const [kept] = await transaction
      .update(menuSessions)
      .set({ status: "active", updatedAt: sql`now()` })
      .where(
        and(
          eq(menuSessions.id, session.id),
          isNotNull(menuSessions.menu),
          gt(menuSessions.createdAt, MENU_CONTENT_KEPT),
        ),
      )
      .returning();
    if (kept) return { session: kept, fresh: false };
    const [copy] = await transaction
      .insert(menuSessions)
      .values({
        userId: session.userId,
        source: session.source,
        url: session.url,
        fileIds: session.fileIds,
        note: session.note,
        googlePlaceId: session.googlePlaceId,
        menuSource: session.menuSource,
        sourceUrl: session.sourceUrl,
        placeName: session.placeName,
      })
      .returning();
    if (!copy) throw new Error(`Could not reopen Menu Session ${session.id}`);
    return { session: copy, fresh: true };
  });
}

export async function deleteOldMenuContent(database: Database): Promise<void> {
  await database
    .update(menuSessions)
    .set({ menu: null })
    .where(
      and(
        eq(menuSessions.status, "closed"),
        isNotNull(menuSessions.menu),
        lt(menuSessions.createdAt, MENU_CONTENT_KEPT),
      ),
    );
}

function comparable(name: string): string {
  return name.trim().toLocaleLowerCase().normalize("NFKD").replaceAll(/\p{M}/gu, "");
}
