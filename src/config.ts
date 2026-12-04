type SharedConfig = {
  botToken: string;
  databaseUrl: string;
  anthropicApiKey: string;
  googleMapsApiKey: string;
  openaiApiKey?: string;
  conversationLog?: string;
};

export type Config =
  | ({ mode: "polling" } & SharedConfig)
  | ({
      mode: "webhook";
      webhookSecret: string;
      publicUrl: string;
      port: number;
    } & SharedConfig);

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): Config {
  const botToken = requiredVariable(environment, "BOT_TOKEN");
  const databaseUrl = requiredVariable(environment, "DATABASE_URL");
  const anthropicApiKey = requiredVariable(environment, "ANTHROPIC_API_KEY");
  const googleMapsApiKey = requiredVariable(environment, "GOOGLE_MAPS_API_KEY");
  const openaiApiKey = environment.OPENAI_API_KEY;
  const conversationLog = environment.CONVERSATION_LOG;
  const shared: SharedConfig = {
    botToken,
    databaseUrl,
    anthropicApiKey,
    googleMapsApiKey,
    ...(openaiApiKey ? { openaiApiKey } : {}),
    ...(conversationLog ? { conversationLog } : {}),
  };
  const mode = environment.UPDATE_MODE ?? "polling";

  if (mode === "polling") return { mode, ...shared };
  if (mode !== "webhook") {
    throw new Error(`UPDATE_MODE must be "polling" or "webhook", got "${mode}"`);
  }

  const webhookSecret = requiredVariable(environment, "WEBHOOK_SECRET");
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(webhookSecret)) {
    throw new Error("WEBHOOK_SECRET may only contain A-Z, a-z, 0-9, _ and - (1-256 characters)");
  }
  return {
    mode,
    ...shared,
    webhookSecret,
    publicUrl: requiredVariable(environment, "PUBLIC_URL").replace(/\/+$/, ""),
    port: Number(environment.PORT ?? 3000),
  };
}

function requiredVariable(environment: NodeJS.ProcessEnv, name: string): string {
  const value = environment[name];
  if (!value) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return value;
}
