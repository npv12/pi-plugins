/**
 * Talks to another extension over Pi's event bus. Each serves one kind of data and knows nothing about pi-sano.
 * Ask on `<name>:rpc:<operation>`, get `{ success, data | error }` on `...:reply:<requestId>`, and hear news on `<name>:<event>`.
 */
import { randomUUID } from "node:crypto";

export interface Bus {
  emit(channel: string, data: unknown): void;
  on(channel: string, handler: (data: unknown) => void): () => void;
}

type Reply =
  { success: true; data?: unknown } | { success: false; error: string };

const TIMEOUT = 10_000;

/** The extension is not installed, or it hangs. A refusal is a plain Error. */
export class NoAnswer extends Error {}

export class Service {
  private readonly bus: Bus;
  private readonly name: string;
  private undo: Array<() => void> = [];

  constructor(bus: Bus, name: string) {
    this.bus = bus;
    this.name = name;
  }

  on(event: string, handler: (data: unknown) => void): void {
    this.undo.push(this.bus.on(`${this.name}:${event}`, handler));
  }

  /** Stops listening and ends open questions. It can be used again afterwards. */
  close(): void {
    for (const undo of this.undo) undo();
    this.undo = [];
  }

  ask<Data = Record<string, unknown>>(
    operation: string,
    request: Record<string, unknown> = {},
    wait = TIMEOUT
  ): Promise<Data> {
    const requestId = randomUUID();
    const channel = `${this.name}:rpc:${operation}`;
    return new Promise((resolve, reject) => {
      const finish = (act: () => void) => {
        clearTimeout(timeout);
        stopListening();
        this.undo = this.undo.filter((undo) => undo !== cancel);
        act();
      };
      const cancel = () =>
        finish(() => reject(new NoAnswer("The session was closed.")));
      const timeout = setTimeout(
        () =>
          finish(() =>
            reject(new NoAnswer(`Nothing answered for ${this.name}.`))
          ),
        wait
      );
      timeout.unref();
      // Before asking: the answer can come back while we are still asking.
      const stopListening = this.bus.on(
        `${channel}:reply:${requestId}`,
        (raw) => {
          const reply = raw as Reply;
          finish(() =>
            reply.success
              ? resolve((reply.data ?? {}) as Data)
              : reject(new Error(reply.error))
          );
        }
      );
      this.undo.push(cancel);
      this.bus.emit(channel, { requestId, ...request });
    });
  }
}
