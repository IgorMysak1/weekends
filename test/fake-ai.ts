import type { AiProvider, AiRequest, AiResponse, AiToolCall } from "../src/ai-provider.js";
import { FIND_PLACE_TOOL, type PlaceQuery } from "../src/find-place-tool.js";
import { MENU_RECEIVED_TOOL, RECOMMEND_FROM_MENU_TOOL } from "../src/menu-received-tool.js";
import { DESCRIBE_ITEMS_TOOL } from "../src/menu-preparation.js";
import { DESCRIBE_MENU_TOOL, MENU_UNREADABLE_TOOL, READ_MENU_TOOL } from "../src/menu-reading.js";
import { MENU_PHOTOS_TOOL } from "../src/maps-menu-photos.js";
import { MENU_FOUND_TOOL, MENU_NOT_FOUND_TOOL } from "../src/place-menu-search.js";
import { RECOMMENDATION_TOOL } from "../src/recommendation-prompt.js";

export type ScriptedAi = AiProvider & { requests: AiRequest[] };

type ScriptedResponse = AiResponse & { chunks?: string[] };

export function scriptedAi(...script: (ScriptedResponse | Error)[]): ScriptedAi {
  const requests: AiRequest[] = [];
  return {
    requests,
    async respond(request, onText) {
      requests.push(structuredClone(request));
      const next = script.shift();
      if (!next) throw new Error("The scripted AI was called more times than expected");
      if (next instanceof Error) throw next;
      const { chunks = [], ...response } = next;
      let textSoFar = "";
      for (const chunk of chunks) {
        textSoFar += chunk;
        onText?.(textSoFar);
        await Promise.resolve();
      }
      return response;
    },
  };
}

let nextToolCallId = 1;

export function saveProfile(input: Record<string, unknown>, text = ""): AiResponse {
  const call: AiToolCall = { id: `call-${nextToolCallId++}`, name: "save_profile", input };
  return { text, toolCalls: [call] };
}

export function says(text: string): AiResponse {
  return { text, toolCalls: [] };
}

export function streams(...chunks: string[]): ScriptedResponse {
  return { text: chunks.join(""), toolCalls: [], chunks };
}

export function menuLink(url: string): AiResponse {
  const call: AiToolCall = {
    id: `call-${nextToolCallId++}`,
    name: MENU_RECEIVED_TOOL.name,
    input: { url },
  };
  return { text: "", toolCalls: [call] };
}

export function menuUnreadable(): AiResponse {
  const call: AiToolCall = {
    id: `call-${nextToolCallId++}`,
    name: MENU_UNREADABLE_TOOL.name,
    input: { reason: "403 Forbidden" },
  };
  return { text: "", toolCalls: [call] };
}

function callsTool(name: string, input: unknown): AiResponse {
  return { text: "", toolCalls: [{ id: `call-${nextToolCallId++}`, name, input }] };
}

export function readsMenu(input: Record<string, unknown>): AiResponse {
  return callsTool(READ_MENU_TOOL.name, input);
}

export function describesMenu(input: Record<string, unknown>): AiResponse {
  return callsTool(DESCRIBE_MENU_TOOL.name, input);
}

export function describesItems(items: Record<string, unknown>[]): AiResponse {
  return callsTool(DESCRIBE_ITEMS_TOOL.name, { items });
}

export function recommends(input: Record<string, unknown>): AiResponse {
  return callsTool(RECOMMENDATION_TOOL.name, input);
}

export function menuWish(wish: string): AiResponse {
  return callsTool(RECOMMEND_FROM_MENU_TOOL.name, { wish });
}

export function findsPlace(input: PlaceQuery): AiResponse {
  return callsTool(FIND_PLACE_TOOL.name, input);
}

export function findsMenu(input: Record<string, unknown>): AiResponse {
  return callsTool(MENU_FOUND_TOOL.name, input);
}

export function findsNoMenu(): AiResponse {
  return callsTool(MENU_NOT_FOUND_TOOL.name, { reason: "No menu online" });
}

export type MenuArea = { left: number; top: number; right: number; bottom: number };

export function picksMenuPhotos(
  photos: (number | { photo: number; menuArea: MenuArea })[],
): AiResponse {
  return callsTool(MENU_PHOTOS_TOOL.name, {
    photos: photos.map((photo) => (typeof photo === "number" ? { photo } : photo)),
  });
}
