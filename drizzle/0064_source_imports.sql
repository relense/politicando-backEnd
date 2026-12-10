CREATE TABLE "source_imports" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "source_imports_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"source" text NOT NULL,
	"dataset" text NOT NULL,
	"url" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sha256" text NOT NULL,
	"bytes" bigint NOT NULL,
	"records" integer,
	"files" jsonb
);
--> statement-breakpoint
CREATE INDEX "source_imports_lookup_idx" ON "source_imports" USING btree ("source","dataset","fetched_at" DESC NULLS LAST);