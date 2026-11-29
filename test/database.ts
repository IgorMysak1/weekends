import { sql } from "drizzle-orm";
import { connectDatabase, type Database } from "../src/database/client.js";

let database: Database | undefined;

export function testDatabase(): Database {
  database ??= connectDatabase(testDatabaseUrl());
  return database;
}

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set (see README)");
  return url;
}

export async function resetDatabase(): Promise<void> {
  const rows = await testDatabase().execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  if (rows.length === 0) return;
  const tables = rows.map((row) => `"public"."${row.tablename}"`).join(", ");
  await testDatabase().execute(sql.raw(`truncate ${tables} restart identity cascade`));
}
