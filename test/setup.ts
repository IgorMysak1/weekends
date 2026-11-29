import { afterAll, beforeEach } from "vitest";
import { closeDatabase } from "../src/database/client.js";
import { resetDatabase, testDatabase } from "./database.js";

beforeEach(resetDatabase);
afterAll(() => closeDatabase(testDatabase()));
