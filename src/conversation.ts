import { and, asc, desc, eq, gt, isNotNull, lt, sql } from "drizzle-orm";
import { RECENT_MILLISECONDS } from "./conversation-state.js";
import type { AiContent, AiMessage, AiProvider, AiRequest } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import {
  type ConversationEntryData,
  type ConversationEntryKind,
  type ConversationEntryRow,
  conversationCompactions,
  conversationEntries,
  type ShownPlace,
} from "./database/schema.js";

export type ConversationEntry = {
  kind: ConversationEntryKind;
  content: string;
  data?: ConversationEntryData;
};

export type PlaceList = { places: ShownPlace[]; otherPlaces?: string; shownAt: Date };

const ENTRIES_KEPT_DAYS = 30;
const KEPT_ENTRIES = 30;
const MIN_SUMMARIZED_ENTRIES = 10;
const EARLIER_PART = "[The earlier part of the conversation was deleted.]";
const COORDINATES = /-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/g;

export const COMPACTION_INSTRUCTIONS = [
  "Summarize the conversation so far between the User and Weekends, a Telegram bot that helps them choose what to eat and drink.",
  "Keep: every Place discussed (its name and its id), every Menu discussed (which Place it was from), decisions made, what the User likes, wants or asked for, and questions still open.",
  "Never include coordinates or any location more precise than a street, and never list menu items, dishes or prices: Menus are read again when needed.",
  "Write plain text only. Don't call any tool.",
].join("\n");

export async function recordInConversation(
  database: Database,
  userId: number,
  entries: ConversationEntry[],
): Promise<void> {
  const kept = entries.filter((entry) => entry.content.trim());
  if (kept.length === 0) return;
  await database.insert(conversationEntries).values(
    kept.map((entry) => ({
      userId,
      kind: entry.kind,
      content: entry.content.replaceAll(COORDINATES, "[location]"),
      data: entry.data ?? null,
    })),
  );
}

export async function conversationForAi(database: Database, userId: number): Promise<AiMessage[]> {
  const { block, entries } = await uncompacted(database, userId);
  const messages = asMessages(block, entries);
  const last = messages.at(-1);
  const lastContent = last && typeof last.content !== "string" ? last.content.at(-1) : undefined;
  if (lastContent?.type === "text") lastContent.cacheUpToHere = true;
  return messages;
}

export async function lastPlaceList(
  database: Database,
  userId: number,
): Promise<PlaceList | undefined> {
  const [row] = await recentWith(database, userId, sql`${conversationEntries.data} ? 'places'`);
  const places = row?.data?.places;
  if (!row || !places) return undefined;
  return {
    places,
    ...(row.data?.otherPlaces ? { otherPlaces: row.data.otherPlaces } : {}),
    shownAt: row.createdAt,
  };
}

export async function currentPlace(
  database: Database,
  userId: number,
): Promise<ShownPlace | undefined> {
  const [row] = await recentWith(database, userId, sql`${conversationEntries.data} ? 'place'`);
  return row?.data?.place;
}

export async function forgetConversation(database: Database, userId: number): Promise<void> {
  await database.delete(conversationEntries).where(eq(conversationEntries.userId, userId));
  await database.delete(conversationCompactions).where(eq(conversationCompactions.userId, userId));
}

export async function deleteOldConversationEntries(database: Database): Promise<void> {
  await database
    .delete(conversationEntries)
    .where(
      lt(conversationEntries.createdAt, sql`now() - make_interval(days => ${ENTRIES_KEPT_DAYS})`),
    );
}

export async function compactConversation(
  database: Database,
  ai: AiProvider,
  userId: number,
  request: Omit<AiRequest, "messages">,
): Promise<void> {
  const { block, entries } = await uncompacted(database, userId);
  const cut = cutBeforeKeptEntries(entries);
  const lastSummarized = entries[cut - 1];
  if (!lastSummarized) return;
  try {
    const compaction = await ai.compact(
      { ...request, messages: asMessages(block, entries.slice(0, cut)) },
      COMPACTION_INSTRUCTIONS,
    );
    if (!compaction) return;
    const values = { block: compaction.block, coversUpTo: lastSummarized.id };
    await database
      .insert(conversationCompactions)
      .values({ userId, ...values })
      .onConflictDoUpdate({
        target: conversationCompactions.userId,
        set: { ...values, createdAt: sql`now()` },
      });
  } catch (error) {
    console.error("Compacting the Conversation failed", error);
  }
}

function cutBeforeKeptEntries(entries: ConversationEntryRow[]): number {
  for (let cut = entries.length - KEPT_ENTRIES; cut >= MIN_SUMMARIZED_ENTRIES; cut--) {
    const first = entries[cut];
    const previous = entries[cut - 1];
    if (first && previous && roleOf(first.kind) === "user" && roleOf(previous.kind) === "assistant")
      return cut;
  }
  return 0;
}

async function uncompacted(database: Database, userId: number) {
  const [compaction] = await database
    .select()
    .from(conversationCompactions)
    .where(eq(conversationCompactions.userId, userId));
  const entries = await database
    .select()
    .from(conversationEntries)
    .where(
      and(
        eq(conversationEntries.userId, userId),
        compaction ? gt(conversationEntries.id, compaction.coversUpTo) : undefined,
      ),
    )
    .orderBy(asc(conversationEntries.id));
  return { block: compaction?.block, entries };
}

function recentWith(database: Database, userId: number, condition: ReturnType<typeof sql>) {
  return database
    .select()
    .from(conversationEntries)
    .where(
      and(
        eq(conversationEntries.userId, userId),
        isNotNull(conversationEntries.data),
        condition,
        gt(
          conversationEntries.createdAt,
          sql`now() - make_interval(secs => ${RECENT_MILLISECONDS / 1000})`,
        ),
      ),
    )
    .orderBy(desc(conversationEntries.id))
    .limit(1);
}

function roleOf(kind: ConversationEntryKind): AiMessage["role"] {
  return kind === "message" || kind === "action" ? "user" : "assistant";
}

function asMessages(block: unknown, entries: ConversationEntryRow[]): AiMessage[] {
  const messages: { role: AiMessage["role"]; content: AiContent[] }[] = block
    ? [{ role: "assistant", content: [{ type: "provider_blocks", blocks: [block] }] }]
    : [];
  for (const entry of entries) {
    const role = roleOf(entry.kind);
    const text: AiContent = { type: "text", text: entry.content };
    const last = messages.at(-1);
    if (last?.role === role && !(block && messages.length === 1)) last.content.push(text);
    else {
      if (role === "assistant" && last?.role !== "user") {
        messages.push({ role: "user", content: [{ type: "text", text: EARLIER_PART }] });
      }
      messages.push({ role, content: [text] });
    }
  }
  return messages;
}
