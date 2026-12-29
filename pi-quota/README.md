# pi-quota

Plan limits and balances of your AI providers, for other Pi extensions to show. It has no UI, no tools and no prompt text. `pi-sano` draws it.

All providers come from [@slkiser/opencode-quota](https://github.com/slkiser/opencode-quota), pinned in `package.json`. None of their code is copied here.

## Install

Run `npm ci` here and link the folder to `~/.pi/agent/extensions/pi-quota`. `common/link.sh` in dotfiles does both.

## Update the providers

```sh
npm run sync
```

It takes the latest release and runs the tests, which use the real library. Commit `package.json` and `package-lock.json`. If a file moved inside the library, only `src/library.ts` needs to change.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Answers |
| --- | --- |
| `quota:rpc:get` | What is known now. Providers that are due are checked in the background |
| `quota:rpc:refresh` | After checking every provider now |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data: Quota }` or `{ success: false, error }`.

| Event | Means |
| --- | --- |
| `quota:ready` | A session opened. Questions sent before it get no answer, so ask again |
| `quota:changed` | Carries the new `Quota` |

`Quota` is described in `src/api.ts`.

```ts
const requestId = crypto.randomUUID();
const stop = pi.events.on(`quota:rpc:get:reply:${requestId}`, (reply) => {
	stop();
	console.log(reply.data.providers);
});
pi.events.emit("quota:rpc:get", { requestId });
```

## How it works

- Nothing is loaded or checked until someone asks. After that, it looks for due providers every minute, after each run and when the model changes.
- The library decides how often a provider is really asked: every 5 minutes by default, or 30 seconds after a run for most.
- Only providers Pi is signed in to are shown, with Pi's own logins. To add one, use `/login`. Claude's limits come from Anthropic, with the login Claude Code keeps in the macOS keychain.
- A sign-in that expired is renewed by Pi. OpenCode's logins and settings are not used.
- Results are kept in memory only, so each Pi window checks for itself, and again in a new session. The library writes one small file, a random key to tell accounts apart: `~/.local/state/opencode/opencode-quota/resolved-auth-key-v1`.
