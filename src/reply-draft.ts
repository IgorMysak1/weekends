import type { Api } from "grammy";

const DRAFT_LIFETIME_REFRESH_MILLISECONDS = 20_000;
const MAX_DRAFT_LENGTH = 4096;

export type ReplyDraft = {
  update(textSoFar: string): void;
  finish(): Promise<void>;
};

export function startReplyDraft(
  api: Api,
  chatId: number,
  draftId: number,
  updateIntervalMilliseconds: number,
): ReplyDraft {
  let queue: Promise<void> = Promise.resolve();
  let latest = "";
  let lastSent: string | undefined;
  let lastScheduledAt = 0;
  let trailingUpdate: ReturnType<typeof setTimeout> | undefined;
  let finished = false;

  const send = (text: string, { force = false } = {}) => {
    lastScheduledAt = Date.now();
    queue = queue.then(async () => {
      if (finished || (text === lastSent && !force)) return;
      lastSent = text;
      await api.sendMessageDraft(chatId, draftId, text).catch((error: unknown) => {
        console.error("Could not update the reply draft", error);
      });
    });
  };

  send("");
  const keepAlive = setInterval(
    () => send(latest, { force: true }),
    DRAFT_LIFETIME_REFRESH_MILLISECONDS,
  );

  return {
    update(textSoFar) {
      latest = textSoFar.slice(0, MAX_DRAFT_LENGTH);
      if (trailingUpdate) return;
      const wait = updateIntervalMilliseconds - (Date.now() - lastScheduledAt);
      if (wait <= 0) {
        send(latest);
        return;
      }
      trailingUpdate = setTimeout(() => {
        trailingUpdate = undefined;
        send(latest);
      }, wait);
    },
    async finish() {
      clearInterval(keepAlive);
      clearTimeout(trailingUpdate);
      await queue;
      finished = true;
    },
  };
}
