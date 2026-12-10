ALTER TABLE "deputies" ADD COLUMN "situation_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "editorial_posts" ADD COLUMN "ai_generated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "editorial_posts" ADD COLUMN "human_reviewed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "editorial_posts" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "editorial_posts" ADD COLUMN "sources" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Every post so far came through the publish API or the repo import, both written by the studio's AI model.
UPDATE "editorial_posts" SET "ai_generated" = true WHERE "author_id" IS NULL;--> statement-breakpoint
-- Statements are now exact quotes only, checked against the article. The ones kept so far may be paraphrases and the
-- articles' text isn't stored to check them: drop them, and judge those articles again on the next budget run.
DELETE FROM "budget_news" n USING "budget_statements" s WHERE n."proposal_id" = s."proposal_id" AND n."article_id" = s."article_id";--> statement-breakpoint
DELETE FROM "budget_statements";
