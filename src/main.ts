import { createBot } from "./bot.js";
import { createClaudeProvider } from "./claude-provider.js";
import {
  conversationLogFile,
  loggedAi,
  loggedPlaces,
  loggedTranscriber,
} from "./conversation-log.js";
import { loadConfig } from "./config.js";
import { closeDatabase, connectDatabase } from "./database/client.js";
import { runMigrations } from "./database/migrate.js";
import { createGooglePlaces } from "./google-places.js";
import { sweepInactiveUsers } from "./inactivity-sweep.js";
import { createOpenAiTranscriber } from "./openai-transcriber.js";
import { createWebhookServer, WEBHOOK_PATH } from "./webhook-server.js";

const config = loadConfig();
const database = connectDatabase(config.databaseUrl);
await runMigrations(database);
console.log("Database connected, migrations applied");

const log = config.conversationLog ? conversationLogFile(config.conversationLog) : undefined;
const ai = createClaudeProvider(config.anthropicApiKey);
const places = createGooglePlaces(config.googleMapsApiKey);
const transcriber = config.openaiApiKey ? createOpenAiTranscriber(config.openaiApiKey) : undefined;
const bot = createBot({
  token: config.botToken,
  database,
  ai: log ? loggedAi(ai, log) : ai,
  places: log ? loggedPlaces(places, log) : places,
  transcriber: log && transcriber ? loggedTranscriber(transcriber, log) : transcriber,
  conversationLog: log,
});
if (config.conversationLog) console.log(`Writing the conversation to ${config.conversationLog}`);
bot.catch((error) =>
  console.error("Error while handling update", error.ctx.update.update_id, error.error),
);

const SWEEP_INTERVAL_MILLISECONDS = 60 * 60_000;
const sweep = () =>
  sweepInactiveUsers(database, (telegramId, text) => bot.api.sendMessage(telegramId, text)).catch(
    (error: unknown) => console.error("The inactivity sweep failed", error),
  );
void sweep();
const sweepTimer = setInterval(() => void sweep(), SWEEP_INTERVAL_MILLISECONDS);
sweepTimer.unref();

if (config.mode === "polling") {
  await bot.api.deleteWebhook();
  process.once("SIGINT", () => void bot.stop());
  process.once("SIGTERM", () => void bot.stop());
  await bot.start({ onStart: (me) => console.log(`Long polling as @${me.username}`) });
  await closeDatabase(database);
} else {
  const server = createWebhookServer(bot, config.webhookSecret);
  server.listen(config.port, () => console.log(`Webhook server listening on :${config.port}`));

  const webhookUrl = `${config.publicUrl}${WEBHOOK_PATH}`;
  await bot.api.setWebhook(webhookUrl, { secret_token: config.webhookSecret });
  console.log(`Webhook registered at ${webhookUrl}`);

  const shutdown = () => server.close(() => void closeDatabase(database));
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
