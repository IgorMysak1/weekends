import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { ADVENTUROUSNESS_LEVELS, DIETS, type Drinks, SPICE_LEVELS } from "../food-profile.js";
import type { Menu } from "../menu.js";
import { PLACE_MENU_ORIGINS, type RememberedMenuSource } from "../places.js";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  telegramId: bigint("telegram_id", { mode: "number" }).notNull().unique(),
  username: text("username"),
  firstName: text("first_name").notNull(),
  languageCode: text("language_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;

export const dietEnum = pgEnum("diet", DIETS);
export const spiceLevelEnum = pgEnum("spice_level", SPICE_LEVELS);
export const adventurousnessEnum = pgEnum("adventurousness", ADVENTUROUSNESS_LEVELS);

export const foodProfiles = pgTable("food_profiles", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  diet: dietEnum("diet"),
  dietNote: text("diet_note"),
  allergies: text("allergies").array(),
  avoid: text("avoid").array(),
  favoriteFoods: text("favorite_foods").array(),
  spiceLevel: spiceLevelEnum("spice_level"),
  drinks: jsonb("drinks").$type<Drinks>(),
  adventurousness: adventurousnessEnum("adventurousness"),
  budget: text("budget"),
  notes: text("notes"),
  clarificationPending: boolean("clarification_pending").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const onboardingMessages = pgTable("onboarding_messages", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["user", "assistant"] }).notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const MENU_SOURCES = ["url", "photos"] as const;
export const MENU_SESSION_STATUSES = ["active", "closed"] as const;

export const menuSourceEnum = pgEnum("menu_source", MENU_SOURCES);
export const menuSessionStatusEnum = pgEnum("menu_session_status", MENU_SESSION_STATUSES);
export const placeMenuSourceEnum = pgEnum("place_menu_source", PLACE_MENU_ORIGINS);

export const menuSessions = pgTable(
  "menu_sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: menuSourceEnum("source").notNull(),
    url: text("url"),
    fileIds: text("file_ids").array().notNull().default([]),
    note: text("note"),
    mediaGroupId: text("media_group_id"),
    googlePlaceId: text("google_place_id"),
    menuSource: placeMenuSourceEnum("menu_source"),
    sourceUrl: text("source_url"),
    menu: jsonb("menu").$type<Menu>(),
    pending: boolean("pending").notNull().default(false),
    status: menuSessionStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("menu_sessions_album").on(table.userId, table.mediaGroupId)],
);

export type MenuSession = typeof menuSessions.$inferSelect;

export const sessionMessages = pgTable(
  "session_messages",
  {
    id: serial("id").primaryKey(),
    sessionId: integer("session_id")
      .notNull()
      .references(() => menuSessions.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("session_messages_session").on(table.sessionId)],
);

export const placeMenuLinks = pgTable("place_menu_links", {
  googlePlaceId: text("google_place_id").primaryKey(),
  placeName: text("place_name").notNull(),
  url: text("url").notNull(),
  menuSource: placeMenuSourceEnum("menu_source").$type<RememberedMenuSource>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PlaceMenuLink = typeof placeMenuLinks.$inferSelect;

export const awaitedPlaceMenus = pgTable("awaited_place_menus", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  googlePlaceId: text("google_place_id").notNull(),
  placeName: text("place_name").notNull(),
  website: text("website"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type AwaitedPlaceMenu = typeof awaitedPlaceMenus.$inferSelect;
