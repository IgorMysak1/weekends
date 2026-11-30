import type { Transcriber } from "../src/transcriber.js";

export function hears(transcripts: Record<string, string>): Transcriber {
  return {
    async transcribe(audio) {
      const fileId = Buffer.from(audio)
        .toString()
        .replace(/^file:/, "");
      const transcript = transcripts[fileId];
      if (transcript === undefined) throw new Error(`No transcript scripted for ${fileId}`);
      return transcript;
    },
  };
}
