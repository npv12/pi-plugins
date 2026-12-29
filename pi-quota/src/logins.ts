/** Pi's logins, in the shape the library reads them. No other login is used. */
import type { CredentialRow, CredentialSource } from "./library.ts";

/** What Pi keeps in auth.json. */
export type PiLogin = { type: "api_key"; key?: string } | { type: "oauth"; access: string; expires: number; [field: string]: unknown };

export interface PiLogins {
	stored(provider: string): PiLogin | undefined;
	/** The key Pi would send. Pi looks up "$NAME" and "!command", and renews a sign-in that expired. */
	key(provider: string): Promise<string | undefined>;
}

/** Pi's provider names where the library uses another. */
const NAMES: Record<string, string> = { "openai-codex": "openai" };

export const libraryName = (piProvider: string): string => NAMES[piProvider] ?? piProvider;
const piNames = (id: string): string[] => [id, ...Object.keys(NAMES).filter((name) => NAMES[name] === id)];

export function piLogins(pi: PiLogins, now = Date.now): CredentialSource {
	return {
		kind: "sqlite", // Only a label: the library accepts no name of our own.
		async readRows({ integrationIds, methods }) {
			const rows = await Promise.all(integrationIds.map((id) => rowOf(id, pi, now)));
			return rows.filter((row) => row !== undefined).filter(({ value }) => !methods || methods.includes(value.type === "oauth" ? "oauth" : "key"));
		},
	};
}

async function rowOf(id: string, pi: PiLogins, now: () => number): Promise<CredentialRow | undefined> {
	const name = piNames(id).find((each) => pi.stored(each));
	if (!name) return undefined;
	const row = { id: `pi:${id}`, integrationId: id, label: "default", active: true };
	const login = pi.stored(name)!;
	if (login.type === "api_key") {
		const key = await pi.key(name);
		return key ? { ...row, value: { type: "api", key } } : undefined;
	}
	if (login.expires <= now()) await pi.key(name);
	// Using a refresh token here could sign Pi out, so it stays with Pi.
	const { refresh: _kept, ...value } = pi.stored(name) as typeof login;
	return { ...row, value };
}
