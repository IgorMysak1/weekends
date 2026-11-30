CREATE TYPE "public"."menu_session_status" AS ENUM('active', 'closed');--> statement-breakpoint
CREATE TYPE "public"."menu_source" AS ENUM('url', 'photos');--> statement-breakpoint
CREATE TABLE "menu_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"source" "menu_source" NOT NULL,
	"url" text,
	"file_ids" text[] DEFAULT '{}' NOT NULL,
	"note" text,
	"media_group_id" text,
	"pending" boolean DEFAULT false NOT NULL,
	"status" "menu_session_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "menu_sessions" ADD CONSTRAINT "menu_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "menu_sessions_album" ON "menu_sessions" USING btree ("user_id","media_group_id");