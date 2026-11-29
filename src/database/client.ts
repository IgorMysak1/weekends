import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export function connectDatabase(url: string) {
  return drizzle(postgres(url, { onnotice: () => {} }));
}

export type Database = ReturnType<typeof connectDatabase>;

export function closeDatabase(database: Database): Promise<void> {
  return database.$client.end();
}
