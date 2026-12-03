import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const pollingEnvironment = {
  BOT_TOKEN: "123:abc",
  DATABASE_URL: "postgres://localhost/weekends",
  ANTHROPIC_API_KEY: "anthropic-key",
  GOOGLE_MAPS_API_KEY: "maps-key",
};
const webhookEnvironment = {
  ...pollingEnvironment,
  UPDATE_MODE: "webhook",
  WEBHOOK_SECRET: "a_Secret-123",
  PUBLIC_URL: "https://weekends.up.railway.app",
};

describe("loadConfig", () => {
  it("defaults to long polling", () => {
    expect(loadConfig(pollingEnvironment)).toEqual({
      mode: "polling",
      botToken: "123:abc",
      databaseUrl: "postgres://localhost/weekends",
      anthropicApiKey: "anthropic-key",
      googleMapsApiKey: "maps-key",
    });
  });

  it("reads the webhook settings in webhook mode", () => {
    expect(loadConfig({ ...webhookEnvironment, PORT: "8080" })).toEqual({
      mode: "webhook",
      botToken: "123:abc",
      databaseUrl: "postgres://localhost/weekends",
      anthropicApiKey: "anthropic-key",
      googleMapsApiKey: "maps-key",
      webhookSecret: "a_Secret-123",
      publicUrl: "https://weekends.up.railway.app",
      port: 8080,
    });
  });

  it("reads the optional OpenAI key for voice messages", () => {
    expect(loadConfig({ ...pollingEnvironment, OPENAI_API_KEY: "openai-key" })).toMatchObject({
      openaiApiKey: "openai-key",
    });
  });

  it("leaves the OpenAI key out when it is empty", () => {
    expect(loadConfig({ ...pollingEnvironment, OPENAI_API_KEY: "" })).not.toHaveProperty(
      "openaiApiKey",
    );
  });

  it("uses port 3000 when PORT is not set", () => {
    expect(loadConfig(webhookEnvironment)).toMatchObject({ port: 3000 });
  });

  it("drops trailing slashes from the public URL", () => {
    expect(
      loadConfig({ ...webhookEnvironment, PUBLIC_URL: "https://example.com//" }),
    ).toMatchObject({
      publicUrl: "https://example.com",
    });
  });

  it.each(["BOT_TOKEN", "DATABASE_URL", "ANTHROPIC_API_KEY", "GOOGLE_MAPS_API_KEY"])(
    "requires %s",
    (name) => {
      expect(() => loadConfig({ ...pollingEnvironment, [name]: undefined })).toThrow(name);
    },
  );

  it.each(["WEBHOOK_SECRET", "PUBLIC_URL"])("requires %s in webhook mode", (name) => {
    expect(() => loadConfig({ ...webhookEnvironment, [name]: "" })).toThrow(name);
  });

  it("rejects an unknown update mode", () => {
    expect(() => loadConfig({ ...pollingEnvironment, UPDATE_MODE: "push" })).toThrow("UPDATE_MODE");
  });

  it("rejects a webhook secret with characters Telegram does not allow", () => {
    expect(() => loadConfig({ ...webhookEnvironment, WEBHOOK_SECRET: "has spaces!" })).toThrow(
      "WEBHOOK_SECRET",
    );
  });
});
