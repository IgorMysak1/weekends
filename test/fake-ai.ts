import type { AiProvider, AiRequest, AiResponse, AiToolCall } from "../src/ai-provider.js";

export type ScriptedAi = AiProvider & { requests: AiRequest[] };

export function scriptedAi(...script: (AiResponse | Error)[]): ScriptedAi {
  const requests: AiRequest[] = [];
  return {
    requests,
    async respond(request) {
      requests.push(structuredClone(request));
      const next = script.shift();
      if (!next) throw new Error("The scripted AI was called more times than expected");
      if (next instanceof Error) throw next;
      return next;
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
