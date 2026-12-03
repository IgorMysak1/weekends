CREATE TYPE "public"."place_menu_source" AS ENUM('own_website', 'linked_from_website', 'matching_page', 'chain_website');--> statement-breakpoint
ALTER TABLE "menu_sessions" ADD COLUMN "google_place_id" text;--> statement-breakpoint
ALTER TABLE "menu_sessions" ADD COLUMN "menu_source" "place_menu_source";--> statement-breakpoint
ALTER TABLE "menu_sessions" ADD COLUMN "source_url" text;