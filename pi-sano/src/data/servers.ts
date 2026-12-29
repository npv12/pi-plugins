/**
 * MCP servers and whether they work. Pi has no call for that, so it is told from what is public:
 * a server that connects is a pending namespace, and one that is connected has tools.
 */
import {
  type ExtensionAPI,
  type ExtensionContext,
  type McpServerConfig,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface Server {
  name: string;
  state: "connected" | "connecting" | "sign-in" | "failed" | "off" | "disabled";
}

type Configs = Record<string, Partial<McpServerConfig>>;
type Pi = Pick<
  ExtensionAPI,
  "getMcpServers" | "getAllTools" | "getPendingNamespaces"
>;

/** Pi says nothing when a server changes, and a missing sign-in is only told while it is still pending. */
const TICK = 100;

export class Servers {
  /** By name. */
  all: readonly Server[] = [];
  private readonly pi: Pi;
  private readonly changed: () => void;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** Why the last attempt of a namespace ended without tools. */
  private readonly problems = new Map<string, "sign-in" | "failed">();
  private readonly followed = new WeakSet<Promise<void>>();

  constructor(pi: Pi, changed: () => void) {
    this.pi = pi;
    this.changed = changed;
  }

  open(session: ExtensionContext): void {
    this.close();
    const files = [join(getAgentDir(), "mcp.json")];
    if (session.isProjectTrusted()) {
      files.push(join(session.cwd, ".pi", "mcp.json"));
    }
    const look = () => {
      const before = JSON.stringify(this.all);
      this.all = this.look(files);
      if (JSON.stringify(this.all) !== before) this.changed();
    };
    look();
    this.timer = setInterval(look, TICK);
    this.timer.unref();
  }

  close(): void {
    clearInterval(this.timer);
    this.problems.clear();
    this.all = [];
  }

  private look(files: readonly string[]): Server[] {
    const configs: Configs = {};
    for (const { name, config } of this.pi.getMcpServers()) {
      configs[name] = config;
    }
    for (const file of files) {
      // A project can change one setting of a server and keep the rest.
      for (const [name, config] of Object.entries(serversIn(file))) {
        configs[name] = { ...configs[name], ...config };
      }
    }
    const names = Object.keys(configs).sort();
    if (!names.length) return [];

    const pending = new Set<string>();
    for (const { namespace, ready } of this.pi.getPendingNamespaces()) {
      pending.add(namespace.name);
      this.follow(namespace.name, ready);
    }
    const connected = new Set(
      this.pi
        .getAllTools()
        // Pi cannot remove the tools of a server that was turned off, so it hides them.
        .filter(({ exposure }) => exposure !== "hidden")
        .map(({ namespace }) => namespace?.name)
    );
    return names.map((name) => {
      const namespace = `mcp__${name.replace(/\W/g, "_")}`;
      const state =
        configs[name]!.enabled === false
          ? "disabled"
          : connected.has(namespace)
            ? "connected"
            : pending.has(namespace)
              ? "connecting"
              : (this.problems.get(namespace) ?? "off");
      return { name, state };
    });
  }

  private follow(namespace: string, ready: Promise<void>): void {
    if (this.followed.has(ready)) return;
    this.followed.add(ready);
    this.problems.delete(namespace);
    ready.catch((error: Error) => {
      const signIn = error.message.includes("needs a sign-in");
      this.problems.set(namespace, signIn ? "sign-in" : "failed");
    });
  }
}

function serversIn(file: string): Configs {
  try {
    const { mcpServers = {} } = JSON.parse(readFileSync(file, "utf8")) as {
      mcpServers?: Configs;
    };
    return mcpServers;
  } catch {
    return {}; // Most projects have none.
  }
}
