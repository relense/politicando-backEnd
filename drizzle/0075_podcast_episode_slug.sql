ALTER TABLE "podcast_feed_episodes" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "podcast_feed_episodes" ADD CONSTRAINT "podcast_feed_episodes_slug_unique" UNIQUE("slug");