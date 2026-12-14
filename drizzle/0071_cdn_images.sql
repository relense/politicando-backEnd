CREATE TABLE "mirrored_images" (
	"source_url" text PRIMARY KEY NOT NULL,
	"cdn_url" text,
	"source_hash" text,
	"checked_at" timestamp with time zone NOT NULL,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "uploaded_at" timestamp with time zone;