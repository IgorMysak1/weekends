import { closeDatabase, connectDatabase } from "./client.js";
import { runMigrations } from "./migrate.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const database = connectDatabase(url);
await runMigrations(database);
await closeDatabase(database);
console.log("Migrations applied");
