/** Answers other extensions over Pi's event bus: `{ success, data | error }` on `<channel>:reply:<requestId>`. */
export interface Bus {
	emit(channel: string, data: unknown): void;
	on(channel: string, handler: (data: unknown) => void): () => void;
}

export type Request = { requestId: string } & Record<string, unknown>;

/** `answer` returns undefined while no session is open. Whoever asked then hears `<name>:ready` and asks again. */
export function serve(bus: Bus, channel: string, answer: (request: Request) => Promise<unknown> | undefined): void {
	bus.on(channel, async (raw) => {
		const request = raw as Request;
		const reply = `${channel}:reply:${request.requestId}`;
		try {
			const data = answer(request);
			if (data) bus.emit(reply, { success: true, data: await data });
		} catch (error) {
			bus.emit(reply, { success: false, error: error instanceof Error ? error.message : String(error) });
		}
	});
}
