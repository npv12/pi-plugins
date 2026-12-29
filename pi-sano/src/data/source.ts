/** Data another extension serves and pi-sano shows: asked for once, then kept up to date. */
import { type Bus, NoAnswer, Service } from "./service.ts";

export class Source<Data> {
  /** Undefined until the extension answers, which is never when it is not installed. */
  data: Data | undefined;
  /** Why the extension cannot work at all. */
  problem: string | undefined;
  /** `refresh` is waiting for its answer. */
  busy = false;
  private readonly changed: () => void;
  private readonly service: Service;
  private readonly wait: number | undefined;

  constructor(bus: Bus, name: string, changed: () => void, wait?: number) {
    this.service = new Service(bus, name);
    this.changed = changed;
    this.wait = wait;
  }

  /** It may load before or after us, so this asks once and also waits for its hello. */
  open(): void {
    this.close();
    this.service.on("ready", () => void this.ask("get"));
    this.service.on("changed", (data) => this.take(data as Data));
    void this.ask("get");
  }

  close(): void {
    this.service.close();
    this.data = this.problem = undefined;
  }

  /** Asks something that does not answer with the data itself, such as the diff of a file. */
  request<Answer>(
    operation: string,
    request?: Record<string, unknown>
  ): Promise<Answer> {
    return this.service.ask<Answer>(operation, request, this.wait);
  }

  /** Asks for work to be done now. Its answer is the data as it is afterwards. */
  async refresh(operation: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.changed();
    await this.ask(operation);
    this.busy = false;
    this.changed();
  }

  private async ask(operation: string): Promise<void> {
    try {
      this.take(await this.service.ask<Data>(operation, {}, this.wait));
    } catch (error) {
      if (error instanceof NoAnswer) return;
      this.problem = (error as Error).message;
      this.changed();
    }
  }

  private take(data: Data): void {
    this.data = data;
    this.problem = undefined;
    this.changed();
  }
}
