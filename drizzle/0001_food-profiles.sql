CREATE TYPE "public"."adventurousness" AS ENUM('stick_to_favorites', 'balanced', 'surprise_me');--> statement-breakpoint
CREATE TYPE "public"."diet" AS ENUM('omnivore', 'vegetarian', 'vegan', 'pescatarian', 'other');--> statement-breakpoint
CREATE TYPE "public"."spice_level" AS ENUM('none', 'mild', 'medium', 'hot');--> statement-breakpoint
CREATE TABLE "food_profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"diet" "diet",
	"diet_note" text,
	"allergies" text[],
	"avoid" text[],
	"favorite_foods" text[],
	"spice_level" "spice_level",
	"drinks" jsonb,
	"adventurousness" "adventurousness",
	"budget" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_profiles_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "food_profiles" ADD CONSTRAINT "food_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;