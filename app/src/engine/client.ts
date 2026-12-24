import type { Reply, Request } from "./worker";

type Pending = { resolve: (value: never) => void; reject: (error: Error) => void };

/** Request and reply over one engine worker. */
export class Engine {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private pending = new Map<number, Pending>();
  private next = 0;
  onProgress: (share: number, bytes: number) => void = () => {};

  constructor() {
    this.worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) {
        this.onProgress(data.progress, data.bytes);
        return;
      }
      const job = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error === undefined) job?.resolve(data.value as never);
      else job?.reject(new Error(data.error));
    };
    this.worker.onerror = (e) => {
      for (const job of this.pending.values()) job.reject(new Error(e.message || "The map engine stopped."));
      this.pending.clear();
    };
  }

  ask<T extends Request["type"]>(request: Extract<Request, { type: T }>): Promise<Reply[T]> {
    const { promise, resolve, reject } = Promise.withResolvers<Reply[T]>();
    const id = this.next++;
    this.pending.set(id, { resolve: resolve as Pending["resolve"], reject });
    this.worker.postMessage({ id, request });
    return promise;
  }
}
