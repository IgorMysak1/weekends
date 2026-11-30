import type { AiProvider, AiRequest, AiResponse, AiToolCall } from "../src/ai-provider.js";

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
