ALTER TABLE "podcast_feed_episodes" ADD COLUMN "parties" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "podcast_feed_episodes" ADD COLUMN "topics" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "podcast_feed_episodes" ADD COLUMN "chapters" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "podcast_feed_episodes" ADD COLUMN "script_html" text;--> statement-breakpoint
ALTER TABLE "podcast_feed_episodes" ADD COLUMN "related_post_slug" text;