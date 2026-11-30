import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { ADVENTUROUSNESS_LEVELS, DIETS, type Drinks, SPICE_LEVELS } from "../food-profile.js";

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
