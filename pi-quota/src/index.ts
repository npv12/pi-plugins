/** Serves quota to other extensions over Pi's event bus. See README.md for the protocol. */
import { readStoredCredential, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { libraryName, type PiLogin } from "./logins.ts";
import { Quotas } from "./quotas.ts";
import { serve } from "./serve.ts";

export default function piQuota(pi: ExtensionAPI): void {
	let ctx: ExtensionContext | undefined;
	/** Starts with the first question, so nothing runs in sessions where nobody asks. */
	let quotas: Promise<Quotas> | undefined;

	function started(session: ExtensionContext): Promise<Quotas> {
		quotas ??= Quotas.open({
			cwd: session.cwd,
			model: () => ({ id: ctx?.model?.id, providerID: ctx?.model && libraryName(ctx.model.provider) }),
			logins: {
				stored: (provider) => readStoredCredential(provider) as PiLogin | undefined,
				key: (provider) => session.modelRegistry.getApiKeyForProvider(provider),
			},
			piProviders: () => [...new Set(session.modelRegistry.getAvailable().map(({ provider }) => provider))],
			changed: (quota) => pi.events.emit("quota:changed", quota),
		}).catch((error) => {
			quotas = undefined; // It may work after an install, without a restart.
			throw error;
		});
		return quotas;
	}

	serve(pi.events, "quota:rpc:get", () => ctx && started(ctx).then((all) => all.get()));
	serve(pi.events, "quota:rpc:refresh", () => ctx && started(ctx).then((all) => all.refresh("manual")));

	const refresh = (reason: "poll" | "turn") => void quotas?.then((all) => all.refresh(reason), () => {});
	/** Pi waits for its handlers, so this does not wait for a check that is still running. */
	function close(): void {
		void quotas?.then((all) => all.close(), () => {});
		quotas = ctx = undefined;
	}

	pi.on("session_start", (_event, session) => {
		close();
		ctx = session;
		pi.events.emit("quota:ready", {});
	});
	pi.on("session_shutdown", close);
	pi.on("model_select", (_event, session) => {
		ctx = session;
		refresh("poll");
	});
	pi.on("agent_end", () => refresh("turn"));
}
