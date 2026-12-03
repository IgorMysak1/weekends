ALTER TYPE "public"."place_menu_source" ADD VALUE 'sent_by_user' BEFORE 'google_maps_photos';--> statement-breakpoint
CREATE TABLE "awaited_place_menus" (
	"user_id" integer PRIMARY KEY NOT NULL,
	"google_place_id" text NOT NULL,
	"place_name" text NOT NULL,
	"website" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "awaited_place_menus" ADD CONSTRAINT "awaited_place_menus_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;