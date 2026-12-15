CREATE TABLE "government_ministry_texts" (
	"government" text NOT NULL,
	"area" text NOT NULL,
	"summary" text NOT NULL,
	"source_label" text NOT NULL,
	"source_url" text NOT NULL,
	"input_hash" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "government_ministry_texts_government_area_pk" PRIMARY KEY("government","area")
);
--> statement-breakpoint
CREATE TABLE "government_post_roles" (
	"post_url" text PRIMARY KEY NOT NULL,
	"government" text NOT NULL,
	"area" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"one_liner" text NOT NULL,
	"duties" jsonb NOT NULL,
	"title_note" text,
	"source_label" text NOT NULL,
	"source_url" text NOT NULL,
	"input_hash" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "government_practice_items" (
	"guid" text PRIMARY KEY NOT NULL,
	"government" text NOT NULL,
	"url" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"title" text NOT NULL,
	"text" text NOT NULL,
	"automatic" boolean DEFAULT false NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "government_practice_members" (
	"guid" text NOT NULL,
	"member_id" text NOT NULL,
	"via" text NOT NULL,
	CONSTRAINT "government_practice_members_guid_member_id_pk" PRIMARY KEY("guid","member_id")
);
--> statement-breakpoint
ALTER TABLE "government_practice_members" ADD CONSTRAINT "government_practice_members_guid_government_practice_items_guid_fk" FOREIGN KEY ("guid") REFERENCES "public"."government_practice_items"("guid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "government_practice_members" ADD CONSTRAINT "government_practice_members_member_id_government_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."government_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "government_practice_published_idx" ON "government_practice_items" USING btree ("published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "government_practice_members_member_idx" ON "government_practice_members" USING btree ("member_id");