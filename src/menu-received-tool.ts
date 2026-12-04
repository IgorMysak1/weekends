import type { AiTool } from "./ai-provider.js";

export const MENU_RECEIVED_TOOL: AiTool = {
  name: "menu_received",
  description:
    "Call this when the User's message contains a link to a restaurant menu (or to a restaurant's page, where the menu probably is). The app reads the menu and answers with a Menu Summary, so write nothing yourself.",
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

export const RECOMMEND_FROM_MENU_TOOL: AiTool = {
  name: "recommend_from_menu",
  description:
    "Call this when the User asks what to order from the menu they sent, or says what they're in the mood for (e.g. something light, no meat today, a dessert with coffee). The app answers with a Recommendation, so write nothing yourself.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      wish: {
        type: "string",
        description:
          "What the User wants, in their own words, made complete with what the conversation so far says it refers to.",
      },
    },
    required: ["wish"],
  },
};

export const MENU_WISH_RULE =
  '- When there is a current Menu and the User asks what to eat or drink from it, or says what they\'re in the mood for, call recommend_from_menu with their wish and write nothing. Write the wish so it stands on its own, using the conversation so far (e.g. "something lighter than the Mega Shawarma"). Food Profile changes still go to save_profile.';

export const EARLIER_MENU_RULE =
  "- When the User asks about a Menu from earlier in the conversation that isn't the current one, call open_earlier_menu with its Place's name, then answer from the items it returns. That Menu becomes the current one.";

export function parseMenuWish(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { wish } = input as Record<string, unknown>;
  return typeof wish === "string" && wish.trim() ? wish.trim() : undefined;
}

export const OPEN_EARLIER_MENU_TOOL: AiTool = {
  name: "open_earlier_menu",
  description:
    'Call this when the User asks about a Menu from earlier in the conversation that isn\'t the current one (e.g. "what was the soup at Luchano?"). The app makes it the current Menu again and returns its items, so you can answer from them.',
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      place: { type: "string", description: "The name of the Place whose Menu it was." },
    },
    required: ["place"],
  },
};

export function parseEarlierMenuPlace(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { place } = input as Record<string, unknown>;
  return typeof place === "string" && place.trim() ? place.trim() : undefined;
}
