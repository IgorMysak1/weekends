import type { AiTool } from "./ai-provider.js";

export const MENU_RECEIVED_TOOL: AiTool = {
  name: "menu_received",
  description:
    "Call this when the User's message contains a link to a restaurant menu (or to a restaurant's page, where the menu probably is). The app reads the menu and answers with a Recommendation, so write nothing yourself.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      url: { type: "string", description: "The link exactly as the User sent it." },
    },
    required: ["url"],
  },
};

export const MENU_RECEIVED_RULE =
  "- If the User sends a link to a restaurant menu or a restaurant's page, call menu_received with the link and write nothing: the app reads the menu and answers. Don't call save_profile for it.";

export function parseMenuUrl(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { url } = input as Record<string, unknown>;
  if (typeof url !== "string") return undefined;
  const candidate = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  try {
    return new URL(candidate).href;
  } catch {
    return undefined;
  }
}
