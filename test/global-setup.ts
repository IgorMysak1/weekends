import { closeDatabase, connectDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { testDatabaseUrl } from "./database.js";

export default async function setup() {
  const database = connectDatabase(testDatabaseUrl());
  try {
    await runMigrations(database);
  } finally {
    await closeDatabase(database);
  }
}
