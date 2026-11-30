import type { Transcriber } from "./transcriber.js";

const TRANSCRIPTION_URL = "https://api.openai.com/v1/audio/transcriptions";
const TRANSCRIPTION_MODEL = "gpt-4o-mini-transcribe";
const TRANSCRIPTION_TIMEOUT_MILLISECONDS = 60_000;

export function createOpenAiTranscriber(apiKey: string): Transcriber {
  return {
    async transcribe(audio) {
      const form = new FormData();
      form.append("model", TRANSCRIPTION_MODEL);
      form.append("response_format", "text");
      form.append("file", new Blob([Uint8Array.from(audio)], { type: "audio/ogg" }), "voice.ogg");
      const response = await fetch(TRANSCRIPTION_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MILLISECONDS),
      });
      if (!response.ok) {
        throw new Error(`OpenAI transcription failed: ${response.status} ${await response.text()}`);
      }
      return response.text();
    },
  };
}
