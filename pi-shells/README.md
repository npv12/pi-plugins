# pi-shells

Pi's own `bash` tool, except that a slow command moves to the background, so the agent can carry on.

- A command moves after 2 minutes, or right away with `Ctrl+B`.
- When it ends, the agent gets a message with the result, and starts working again if it was idle.
- `Esc` stops a command the agent waits for, but not one in the background.
- They stop when you quit Pi, open another session or type `/reload`.

Pi still runs every command itself: shell, timeouts and shortened output are unchanged. In subagents and `pi -p`, which end with their last answer, commands never move.

It has no UI. `pi-sano` lists the shells in the sidebar, where a click shows the output and a button to stop it.

Link this folder to `~/.pi/agent/extensions/pi-shells`. `common/link.sh` in dotfiles does it. `Ctrl+B` also moves the cursor left in Pi; `keybindings.json` in dotfiles leaves that to the arrow key.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Does |
| --- | --- |
| `shells:rpc:get` | Answers with the shells |
| `shells:rpc:stop` | Stops the one with `id` |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data: Shells }` or `{ success: false, error }`.

| Event | Means |
| --- | --- |
| `shells:ready` | A session opened. Questions sent before it get no answer, so ask again |
| `shells:changed` | Carries the new `Shells`, every second while one runs |

`Shells` is described in `src/api.ts`. The message the agent gets has the type `shell-ended`, with the `Shell` as its details. That is also how ended shells are still listed when a session is opened again.
