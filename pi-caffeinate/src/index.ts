/** Runs `caffeinate -i` when another extension asks for it over Pi's event bus. See README.md for the protocol. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import type { Caffeinate } from "./api.ts";
import { serve } from "./serve.ts";

/** Pi loads extensions again for `/new` and `/reload`. This outlives that, so the Mac stays awake. */
const kept = globalThis as { [key: symbol]: ChildProcess | undefined };
const KEY = Symbol.for("pi-caffeinate");

export default function piCaffeinate(pi: ExtensionAPI): void {
	const stateFile = process.env.PI_CAFFEINATE_STATE_FILE;

	if (stateFile) {
		const readState = (): boolean => {
			try {
				return readFileSync(stateFile, "utf8").trim() === "1";
			} catch {
				return false;
			}
		};
		const state = async (): Promise<Caffeinate> => ({ on: readState() });
		const toggle = async (): Promise<Caffeinate> => {
			const next = !readState();
			writeFileSync(stateFile, next ? "1\n" : "0\n", "utf8");
			return { on: next };
		};
		serve(pi.events, "caffeinate:rpc:get", state);
		serve(pi.events, "caffeinate:rpc:toggle", toggle);
		pi.on("session_start", () => pi.events.emit("caffeinate:ready", {}));
		return;
	}

	if (process.platform !== "darwin") return;

	const state = async (): Promise<Caffeinate> => ({ on: kept[KEY] !== undefined });

	async function toggle(): Promise<Caffeinate> {
		const running = kept[KEY];
		if (running) {
			kept[KEY] = undefined;
			running.kill();
			return state();
		}
		// With -w it ends with Pi, even when Pi is killed.
		const child = spawn("/usr/bin/caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
		await new Promise((resolve, reject) => child.once("spawn", resolve).once("error", reject));
		child.once("exit", () => {
			if (kept[KEY] === child) kept[KEY] = undefined;
		});
		child.unref();
		kept[KEY] = child;
		return state();
	}

	serve(pi.events, "caffeinate:rpc:get", state);
	serve(pi.events, "caffeinate:rpc:toggle", toggle);
	pi.on("session_start", () => pi.events.emit("caffeinate:ready", {}));
}
