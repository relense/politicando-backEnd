CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
ALTER TABLE "articles" ADD COLUMN "search_text" text GENERATED ALWAYS AS (translate(lower(title || ' ' || excerpt), 'áàâãäåéèêëíìîïóòôõöúùûüçñý', 'aaaaaaeeeeiiiiooooouuuucny')) STORED;--> statement-breakpoint
ALTER TABLE "initiatives" ADD COLUMN "title_words" "tsvector" GENERATED ALWAYS AS (to_tsvector('portuguese', title)) STORED;--> statement-breakpoint
ALTER TABLE "initiatives" ADD COLUMN "title_folded" text GENERATED ALWAYS AS (translate(lower(title), 'áàâãäåéèêëíìîïóòôõöúùûüçñý', 'aaaaaaeeeeiiiiooooouuuucny')) STORED;--> statement-breakpoint
CREATE INDEX "articles_search_idx" ON "articles" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "initiatives_title_words_idx" ON "initiatives" USING gin ("title_words");--> statement-breakpoint
CREATE INDEX "initiatives_title_search_idx" ON "initiatives" USING gin ("title_folded" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "initiatives_number_idx" ON "initiatives" USING btree ("number");--> statement-breakpoint
CREATE INDEX "local_elected_name_search_idx" ON "local_elected" USING gin (translate(upper("name"), 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'AAAAAEEEEIIIIOOOOOUUUUCN') gin_trgm_ops);
