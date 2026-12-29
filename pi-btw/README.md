# pi-btw

A parallel side conversation alongside the main agent, with multi-turn follow-ups and read-only repo tools (`read`, `grep`, `find`, `ls`). It has no UI, adds no tools to the main agent, and never alters the main conversation unless you explicitly send a takeaway back. `pi-sano` draws it.

Inspired by [`pi-btw`](https://pi.dev/packages/pi-btw).

## Commands

- `/btw [question]` — open the side conversation, and ask `question` if given. Subsequent calls continue the thread as follow-ups.
- `/btw:new [question]` — start a fresh side thread with a new snapshot of the main session.
- `/btw:tangent [question]` — start a contextless side thread without the main session history.

Side turns run directly through `modelRegistry.streamSimple`, so they work even while the main agent is busy. The thread is persisted as a custom session entry (`btw`, never sent to the main model), so it survives `/reload` and branch switches.

## Install

Link this folder to `~/.pi/agent/extensions/pi-btw`. `common/link.sh` in dotfiles does it.

By default, `pi-btw` uses the main session's current model and thinking level. To override it, create `~/.pi/agent/pi-btw.json`:

```json
{ "model": "openai-codex/gpt-6.3-astra#low", "tools": true }
```

Both fields are optional. Set `"tools": false` for pure text-only side answers.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Does |
| --- | --- |
| `btw:rpc:get` | Answers with the current `Btw` state |
| `btw:rpc:ask` | Asks `{ text, mode?, fresh? }` in the side thread and answers right away. Progress comes as `btw:changed` |
| `btw:rpc:stop` | Stops an in-flight side turn and keeps partial text |
| `btw:rpc:clear` | Starts a fresh thread, optionally switching `{ mode }` |
| `btw:rpc:mode` | Switches between `"context"` and `"tangent"` (`{ mode }`) |
| `btw:rpc:inject` | Sends `{ kind?: "last" \| "thread" }` from the side thread into the main conversation |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data: Btw }` or `{ success: false, error }`.

| Event | Means |
| --- | --- |
| `btw:ready` | A session opened. Questions sent before it get no answer, so ask again |
| `btw:changed` | Carries the new `Btw` state |
| `btw:open` | A `/btw*` command was invoked and wants the UI opened |

`Btw` is described in `src/api.ts`.
