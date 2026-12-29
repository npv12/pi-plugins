/** Extensions that are set up for this folder, apart from the ones built into Pi. */
import {
  DefaultPackageManager,
  SettingsManager,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

export interface Plugin {
  name: string;
  version: string;
  readme: string;
}

/** Pi has no call for what it loaded, so this resolves the same settings and folders. It never installs anything. */
export async function findPlugins(
  cwd: string,
  projectTrusted: boolean
): Promise<Plugin[]> {
  const agentDir = getAgentDir();
  const settingsManager = SettingsManager.create(cwd, agentDir, {
    projectTrusted,
  });
  const { extensions } = await new DefaultPackageManager({
    cwd,
    agentDir,
    settingsManager,
  }).resolve(async () => "skip");
  const roots = new Set(
    extensions.filter(({ enabled }) => enabled).map(({ path }) => rootOf(path))
  );
  return [...roots].map(describe).sort((a, b) => a.name.localeCompare(b.name));
}

/** The folder with its package.json, or the file itself when it is a single script. */
export function rootOf(path: string): string {
  for (
    let dir = dirname(path);
    basename(dir) !== "extensions" && dir !== dirname(dir);
    dir = dirname(dir)
  ) {
    if (existsSync(join(dir, "package.json"))) return dir;
  }
  return path;
}

function describe(root: string): Plugin {
  const read = (file: string) =>
    existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "";
  const { version = "" } = JSON.parse(read("package.json") || "{}") as {
    version?: string;
  };
  return {
    name: basename(root).replace(/\.[jt]s$/, ""),
    version,
    readme: read("README.md"),
  };
}

/** Names of the MCP servers in Pi's own settings files. Pi tells extensions only about servers that extensions added. */
export function configuredServers(
  cwd: string,
  projectTrusted: boolean
): string[] {
  const files = [
    join(getAgentDir(), "mcp.json"),
    ...(projectTrusted ? [join(cwd, ".pi", "mcp.json")] : []),
  ];
  return [...new Set(files.flatMap(serversIn))].sort();
}

function serversIn(file: string): string[] {
  try {
    const { mcpServers = {} } = JSON.parse(readFileSync(file, "utf8")) as {
      mcpServers?: object;
    };
    return Object.keys(mcpServers);
  } catch {
    return []; // Most projects have none.
  }
}
