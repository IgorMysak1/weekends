import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaContentBlockParam,
  BetaMessage,
  BetaMessageParam,
  BetaToolUnion,
  BetaMessageStreamParams,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type {
  AiContent,
  AiMessage,
  AiProvider,
  AiRequest,
  AiResponse,
  AiUsage,
} from "./ai-provider.js";

const MODEL = "claude-sonnet-5-5";
const MAX_TOKENS = 16_000;
const MAX_WEB_USES = 5;
const MAX_CONTINUATIONS = 5;
const MAX_SUMMARY_TOKENS = 8000;
const COMPACTION_BETA = "compact-2026-09-04";
const CACHED = { type: "ephemeral" } as const;

export function createClaudeProvider(apiKey: string): AiProvider {
  const client = new Anthropic({ apiKey });
  return {
    async respond(request, onText) {
      const claudeRequest = toClaudeRequest(request);
      const content: BetaContentBlock[] = [];
      let textSoFar = "";
      let lastUsage: BetaMessage["usage"] | undefined;
      for (let continuation = 0; continuation <= MAX_CONTINUATIONS; continuation++) {
        const stream = client.beta.messages.stream({
          ...claudeRequest,
          messages: [
            ...claudeRequest.messages,
            ...(content.length > 0
              ? [{ role: "assistant" as const, content: content as BetaContentBlockParam[] }]
              : []),
          ],
        });
        stream.on("text", (textDelta) => {
          textSoFar += textDelta;
          onText?.(textSoFar);
        });
        const message = await stream.finalMessage();
        if (message.stop_reason === "refusal") {
          throw new Error(
            `Claude declined the request (${message.stop_details?.category ?? "no category"})`,
          );
        }
        if (message.stop_reason === "max_tokens") {
          throw new Error("Claude's reply was cut off at the token limit");
        }
        lastUsage = message.usage;
        content.push(...message.content);
        if (message.stop_reason !== "pause_turn") break;
      }
      return { ...fromClaudeMessage({ content }), usage: usage(lastUsage) };
    },
    async compact(request, instructions) {
      const message = await client.beta.messages
        .stream(compactionRequest(request, instructions))
        .finalMessage();
      const [block] = message.content;
      if (message.stop_reason !== "compaction" || block?.type !== "compaction") return undefined;
      if (block.content === null) return undefined;
      return { block };
    },
  };
}

export function compactionRequest(
  request: AiRequest,
  instructions: string,
): BetaMessageStreamParams {
  const claudeRequest = toClaudeRequest(request);
  return {
    ...claudeRequest,
    max_tokens: MAX_SUMMARY_TOKENS,
    betas: withBeta(claudeRequest.betas, COMPACTION_BETA),
    compaction: { type: "summarize", instructions },
  };
}

function withBeta(betas: BetaMessageStreamParams["betas"], beta: string) {
  return betas?.includes(beta) ? betas : [...(betas ?? []), beta];
}

export function toClaudeRequest(request: AiRequest): BetaMessageStreamParams {
  const tools: BetaToolUnion[] = request.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
    eager_input_streaming: true,
  }));
  if (request.webSearch) {
    const blocked_domains = request.webSearch.blockedDomains;
    tools.push(
      { type: "web_search_20260209", name: "web_search", max_uses: MAX_WEB_USES, blocked_domains },
      { type: "web_fetch_20260209", name: "web_fetch", max_uses: MAX_WEB_USES, blocked_domains },
    );
  } else if (request.messages.some(hasUrl)) {
    tools.push({ type: "web_fetch_20260209", name: "web_fetch", max_uses: 3 });
  }
  const betas = ["server-side-fallback-2026-07-01"];
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    betas: request.messages.some(hasCompaction) ? withBeta(betas, COMPACTION_BETA) : betas,
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
    ...(request.cached ? { cache_control: CACHED } : {}),
    system: claudeSystem(request),
    messages: request.messages.map(toClaudeMessage),
    tools,
  };
}

function claudeSystem({ system, context, cached }: AiRequest): BetaMessageStreamParams["system"] {
  if (!context && !cached) return system;
  const texts = [system, ...(context ? [context] : [])];
  return texts.map((text, index) => ({
    type: "text" as const,
    text,
    ...(cached && index === texts.length - 1 ? { cache_control: CACHED } : {}),
  }));
}

function hasCompaction(message: AiMessage): boolean {
  return (
    typeof message.content !== "string" &&
    message.content.some(
      (content) =>
        content.type === "provider_blocks" &&
        Array.isArray(content.blocks) &&
        content.blocks.some(
          (block: unknown) =>
            typeof block === "object" &&
            block !== null &&
            (block as { type?: unknown }).type === "compaction",
        ),
    )
  );
}

function usage(claudeUsage: BetaMessage["usage"] | undefined): AiUsage | undefined {
  if (!claudeUsage) return undefined;
  return {
    inputTokens: claudeUsage.input_tokens,
    cacheReadTokens: claudeUsage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: claudeUsage.cache_creation_input_tokens ?? 0,
    outputTokens: claudeUsage.output_tokens,
  };
}

export function fromClaudeMessage(
  message: Pick<BetaMessage, "content"> & { usage?: BetaMessage["usage"] },
): AiResponse {
  const texts: string[] = [];
  const toolCalls: AiResponse["toolCalls"] = [];
  for (const block of message.content) {
    if (block.type === "text") texts.push(block.text);
    else if (block.type === "tool_use") {
      toolCalls.push({ id: block.id, name: block.name, input: block.input });
    }
  }
  return {
    text: texts.join("\n\n").trim(),
    toolCalls,
    replay: [{ type: "provider_blocks", blocks: message.content }],
    ...(message.usage ? { usage: usage(message.usage) } : {}),
  };
}

function toClaudeMessage(message: AiMessage): BetaMessageParam {
  return {
    role: message.role,
    content:
      typeof message.content === "string"
        ? message.content
        : message.content.flatMap(toClaudeContent),
  };
}

function toClaudeContent(content: AiContent): BetaContentBlockParam[] {
  if (content.type === "provider_blocks") return content.blocks as BetaContentBlockParam[];
  return [toClaudeBlock(content)];
}

function toClaudeBlock(
  content: Exclude<AiContent, { type: "provider_blocks" }>,
): BetaContentBlockParam {
  switch (content.type) {
    case "text": {
      return {
        type: "text",
        text: content.text,
        ...(content.cacheUpToHere ? { cache_control: CACHED } : {}),
      };
    }
    case "image": {
      return {
        type: "image",
        source: { type: "base64", media_type: content.mediaType, data: content.data },
      };
    }
    case "document": {
      return {
        type: "document",
        source: { type: "base64", media_type: content.mediaType, data: content.data },
      };
    }
    case "url": {
      return { type: "text", text: content.url };
    }
    case "tool_call": {
      return { type: "tool_use", id: content.id, name: content.name, input: content.input };
    }
    case "tool_result": {
      return {
        type: "tool_result",
        tool_use_id: content.toolCallId,
        content: content.content,
        is_error: content.isError ?? false,
      };
    }
  }
}

function hasUrl(message: AiMessage): boolean {
  return (
    typeof message.content !== "string" && message.content.some((content) => content.type === "url")
  );
}
