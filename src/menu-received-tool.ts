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

export function menuWishRule(placeName: string | undefined): string {
  const place = placeName ? ` from ${placeName}` : "";
  return `- The User is looking at a menu${place}. When they ask what to eat or drink, or say what they're in the mood for, call recommend_from_menu with their wish and write nothing. Write the wish so it stands on its own, using the conversation so far (e.g. "something lighter than the Mega Shawarma"). Food Profile changes still go to save_profile.`;
}

export function parseMenuWish(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { wish } = input as Record<string, unknown>;
  return typeof wish === "string" && wish.trim() ? wish.trim() : undefined;
}
