import { describe, expect, it } from "vitest";
import type { AiRequest } from "./ai-provider.js";
import { fromClaudeMessage, toClaudeRequest } from "./claude-provider.js";

const tool = {
  name: "save_profile",
  description: "Save facts.",
  inputSchema: { type: "object" as const, properties: { diet: { type: "string" } } },
};

describe("toClaudeRequest", () => {
  it("sends the system prompt, messages and tools to Claude Sonnet 5.5", () => {
    const request: AiRequest = {
      system: "Be brief.",
      messages: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello! What do you eat?" },
        { role: "user", content: "vegan" },
      ],
      tools: [tool],
    };

    expect(toClaudeRequest(request)).toMatchObject({
      model: "claude-sonnet-5-5",
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      system: "Be brief.",
      messages: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello! What do you eat?" },
        { role: "user", content: "vegan" },
      ],
      tools: [
        {
          name: "save_profile",
          description: "Save facts.",
          input_schema: { type: "object", properties: { diet: { type: "string" } } },
        },
      ],
    });
  });

  it("maps tool calls and tool results to Claude's tool_use and tool_result blocks", () => {
    const request: AiRequest = {
      system: "",
      tools: [tool],
      messages: [
        { role: "user", content: "vegan" },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Saving." },
            { type: "tool_call", id: "toolu_1", name: "save_profile", input: { diet: "vegan" } },
          ],
        },
        {
          role: "user",
          content: [
            { type: "tool_result", toolCallId: "toolu_1", content: "Saved.", isError: false },
          ],
        },
      ],
    };

    expect(toClaudeRequest(request).messages.slice(1)).toEqual([
      {
        role: "assistant",
        content: [
          { type: "text", text: "Saving." },
          { type: "tool_use", id: "toolu_1", name: "save_profile", input: { diet: "vegan" } },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "toolu_1", content: "Saved.", is_error: false },
        ],
      },
    ]);
  });

  it("passes images and PDFs natively, and lets Claude fetch URLs with web fetch", () => {
    const request: AiRequest = {
      system: "",
      tools: [],
      messages: [
        {
          role: "user",
          content: [
            { type: "image", mediaType: "image/jpeg", data: "aW1hZ2U=" },
            { type: "document", mediaType: "application/pdf", data: "cGRm" },
            { type: "url", url: "https://example.com/menu" },
          ],
        },
      ],
    };

    const claudeRequest = toClaudeRequest(request);

    expect(claudeRequest.messages[0]?.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "aW1hZ2U=" } },
      {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: "cGRm" },
      },
      { type: "text", text: "https://example.com/menu" },
    ]);
    expect(claudeRequest.tools).toEqual([
      expect.objectContaining({ type: "web_fetch_20260209", name: "web_fetch" }),
    ]);
  });
});

describe("web search", () => {
  it("lets Claude search and fetch the web, never on the blocked domains", () => {
    const request: AiRequest = {
      system: "",
      tools: [tool],
      messages: [{ role: "user", content: "Find the menu of Café Louvre." }],
      webSearch: { blockedDomains: ["glovoapp.com", "wolt.com"] },
    };

    expect(toClaudeRequest(request).tools?.slice(1)).toEqual([
      {
        type: "web_search_20260209",
        name: "web_search",
        max_uses: 5,
        blocked_domains: ["glovoapp.com", "wolt.com"],
      },
      {
        type: "web_fetch_20260209",
        name: "web_fetch",
        max_uses: 5,
        blocked_domains: ["glovoapp.com", "wolt.com"],
      },
    ]);
  });
});

describe("fromClaudeMessage", () => {
  it("returns the text and the client tool calls, skipping thinking and server tool blocks", () => {
    const response = fromClaudeMessage({
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: "Got it." },
        { type: "server_tool_use", id: "srvtoolu_1", name: "web_fetch", input: {} },
        { type: "text", text: "Anything else?" },
        { type: "tool_use", id: "toolu_2", name: "save_profile", input: { avoid: [] } },
      ],
    } as never);

    expect(response).toMatchObject({
      text: "Got it.\n\nAnything else?",
      toolCalls: [{ id: "toolu_2", name: "save_profile", input: { avoid: [] } }],
    });
  });
});

describe("replaying Claude's own turn", () => {
  it("sends the assistant turn back exactly as Claude wrote it, thinking blocks included", () => {
    const content = [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "tool_use", id: "toolu_3", name: "save_profile", input: { diet: "vegan" } },
    ];
    const { replay } = fromClaudeMessage({ content } as never);

    const request = toClaudeRequest({
      system: "",
      tools: [],
      messages: [
        { role: "user", content: "vegan" },
        { role: "assistant", content: replay ?? [] },
      ],
    });

    expect(request.messages[1]).toEqual({ role: "assistant", content });
  });
});
