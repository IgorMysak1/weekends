export type AlbumCollector = {
  collect(albumKey: string, onComplete: () => Promise<void>): void;
  idle(): Promise<void>;
};

export function createAlbumCollector(waitMilliseconds: number): AlbumCollector {
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const running = new Set<Promise<void>>();
  let wakeIdle: (() => void) | undefined;

  const settled = () => {
    if (waiting.size === 0 && running.size === 0) wakeIdle?.();
  };

  return {
    collect(albumKey, onComplete) {
      clearTimeout(waiting.get(albumKey));
      waiting.set(
        albumKey,
        setTimeout(() => {
          waiting.delete(albumKey);
          const completion = onComplete()
            .catch((error: unknown) => console.error("Could not answer an album", error))
            .finally(() => {
              running.delete(completion);
              settled();
            });
          running.add(completion);
        }, waitMilliseconds),
      );
    },
    async idle() {
      while (waiting.size > 0 || running.size > 0) {
        await new Promise<void>((resolve) => {
          wakeIdle = resolve;
        });
      }
    },
  };
}
