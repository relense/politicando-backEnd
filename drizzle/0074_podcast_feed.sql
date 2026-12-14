CREATE TABLE "podcast_feed_episodes" (
	"guid" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"duration_seconds" integer NOT NULL,
	"episode_number" integer,
	"audio_url" text NOT NULL,
	"audio_bytes" integer NOT NULL,
	"image_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "podcast_feed_episodes_published_idx" ON "podcast_feed_episodes" USING btree ("published_at" DESC NULLS LAST);