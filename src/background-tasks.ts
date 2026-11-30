export type BackgroundTasks<Result> = {
  run(key: number, task: () => Promise<Result>): Promise<Result>;
  idle(): Promise<void>;
};

export function createBackgroundTasks<Result>(): BackgroundTasks<Result> {
  const running = new Map<number, Promise<Result>>();
  return {
    run(key, task) {
      const existing = running.get(key);
      if (existing) return existing;
      const started = task().finally(() => running.delete(key));
      running.set(key, started);
      return started;
    },
    async idle() {
      while (running.size > 0) await Promise.allSettled(running.values());
    },
  };
}
