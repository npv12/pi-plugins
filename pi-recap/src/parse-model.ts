const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** "provider/id#thinking". Ids may contain "/". Without "#", thinking is off; "none" means the same. */
export function parseModel(value: string): { provider: string; id: string; thinking: string } {
	const [, provider, id, level = "off"] = /^([^/#]+)\/([^#]+)(?:#(.+))?$/.exec(value.trim()) ?? [];
	const thinking = level === "none" ? "off" : level;
	if (!provider || !id || !LEVELS.includes(thinking)) throw new Error(`Invalid recap model "${value}". Use provider/id or provider/id#thinking.`);
	return { provider, id, thinking };
}
