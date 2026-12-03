export type AiContent =
  | { type: "text"; text: string }
  | {
      type: "image";
      mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
      data: string;
    }
  | { type: "document"; mediaType: "application/pdf"; data: string }
  | { type: "url"; url: string }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | { type: "tool_result"; toolCallId: string; content: string; isError?: boolean }
  | { type: "provider_blocks"; blocks: unknown };

export type AiMessage = { role: "user" | "assistant"; content: string | AiContent[] };

export type AiTool = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; [key: string]: unknown };
};

export type AiToolCall = { id: string; name: string; input: unknown };

export type WebSearch = { blockedDomains: string[] };

export type AiRequest = {
  system: string;
  messages: AiMessage[];
  tools: AiTool[];
  webSearch?: WebSearch;
};

export type AiResponse = {
  text: string;
  toolCalls: AiToolCall[];
  replay?: AiContent[];
};

export type OnText = (textSoFar: string) => void;

export interface AiProvider {
  respond(request: AiRequest, onText?: OnText): Promise<AiResponse>;
}
