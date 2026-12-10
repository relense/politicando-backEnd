import { max } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { deputies } from "../db/schema.js";

/**
 * When the parliament's data was last imported: every sync stamps all deputies (and
 * initiatives, with their votes) with the same time. Null before the first sync.
 */
export const parliamentAsOf = async (db: Db): Promise<string | null> => {
  const [row] = await db.select({ at: max(deputies.updatedAt) }).from(deputies);
  return row?.at?.toISOString() ?? null;
};

export const ASOF_DESCRIPTION = "When the parliament's data behind this was last imported (null before the first import)";
