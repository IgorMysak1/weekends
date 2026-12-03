CREATE TABLE "place_menu_links" (
	"google_place_id" text PRIMARY KEY NOT NULL,
	"place_name" text NOT NULL,
	"url" text NOT NULL,
	"menu_source" "place_menu_source" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
