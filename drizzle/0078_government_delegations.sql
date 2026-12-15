CREATE TABLE "government_delegations" (
	"pdf_url" text PRIMARY KEY NOT NULL,
	"government" text NOT NULL,
	"label" text NOT NULL,
	"page_url" text,
	"published_on" date,
	"summary" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
