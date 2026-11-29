import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export function connectDatabase(url: string) {
  return drizzle(postgres(url, { onnotice: () => {} }), { schema });
}

export type Database = ReturnType<typeof connectDatabase>;

export function closeDatabase(database: Database): Promise<void> {
  return database.$client.end();
}
