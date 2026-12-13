CREATE TABLE "leadership_article_checks" (
	"article_id" integer PRIMARY KEY NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claims" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leadership_claims" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "leadership_claims_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"party" text NOT NULL,
	"key" text NOT NULL,
	"status" text NOT NULL,
	"person" text,
	"title" text,
	"event_date" date,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"remind_on" date,
	"raised_at" timestamp with time zone,
	"feedback_id" integer
);
--> statement-breakpoint
CREATE TABLE "party_leadership_checks" (
	"party" text PRIMARY KEY NOT NULL,
	"verified_at" timestamp with time zone,
	"verified_how" text,
	"verified_source" text,
	"checked_at" timestamp with time zone,
	"result" text,
	"detail" text,
	"raised_detail" text
);
--> statement-breakpoint
ALTER TABLE "leadership_article_checks" ADD CONSTRAINT "leadership_article_checks_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leadership_claims" ADD CONSTRAINT "leadership_claims_feedback_id_feedback_messages_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."feedback_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "leadership_claims_key_idx" ON "leadership_claims" USING btree ("party","key");--> statement-breakpoint
CREATE INDEX "leadership_claims_remind_idx" ON "leadership_claims" USING btree ("remind_on");