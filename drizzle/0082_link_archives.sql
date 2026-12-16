CREATE TABLE "link_archives" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "link_archives_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"url" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"arquivo_pt_url" text,
	"arquivo_pt_at" timestamp with time zone,
	"arquivo_pt_next_at" timestamp with time zone DEFAULT now(),
	"arquivo_pt_attempts" smallint DEFAULT 0 NOT NULL,
	"wayback_url" text,
	"wayback_at" timestamp with time zone,
	"wayback_job_id" text,
	"wayback_job_at" timestamp with time zone,
	"wayback_next_at" timestamp with time zone DEFAULT now(),
	"wayback_attempts" smallint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'unknown' NOT NULL,
	"final_url" text,
	"last_checked_at" timestamp with time zone,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	CONSTRAINT "link_archives_url_unique" UNIQUE("url")
);
--> statement-breakpoint
ALTER TABLE "articles" ADD COLUMN "link_id" integer;--> statement-breakpoint
CREATE INDEX "link_archives_wayback_queue_idx" ON "link_archives" USING btree ("wayback_next_at","first_seen_at" DESC NULLS LAST) WHERE wayback_next_at is not null;--> statement-breakpoint
CREATE INDEX "link_archives_arquivo_queue_idx" ON "link_archives" USING btree ("arquivo_pt_next_at","first_seen_at" DESC NULLS LAST) WHERE arquivo_pt_next_at is not null;--> statement-breakpoint
CREATE INDEX "link_archives_check_idx" ON "link_archives" USING btree ("next_check_at");--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_link_id_link_archives_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."link_archives"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "articles_unlinked_idx" ON "articles" USING btree ("id" DESC NULLS LAST) WHERE link_id is null;