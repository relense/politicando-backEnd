ALTER TABLE "contract_party_stats" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "contract_party_stats" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "contract_party_stats" ADD COLUMN "counterparts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "contract_party_stats" ADD COLUMN "latest_ids" text[] DEFAULT '{}'::text[] NOT NULL;