CREATE TABLE "contract_party_stats" (
	"nif" text NOT NULL,
	"role" text NOT NULL,
	"count" integer NOT NULL,
	"total" double precision NOT NULL,
	"direct_awards" integer NOT NULL,
	"direct_award_total" double precision NOT NULL,
	"by_procedure" jsonb NOT NULL,
	"by_year" jsonb NOT NULL,
	"by_cpv" jsonb NOT NULL,
	"consortium_count" integer NOT NULL,
	"consortium_total" double precision NOT NULL,
	CONSTRAINT "contract_party_stats_nif_role_pk" PRIMARY KEY("nif","role")
);
--> statement-breakpoint
CREATE INDEX "contracts_cpv_division_idx" ON "contracts" USING btree (left("cpv", 2),"published_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "contracts_cpv_code_idx" ON "contracts" USING btree (split_part("cpv", '-', 1),"published_at" DESC NULLS LAST,"id" DESC NULLS LAST);