# pi-caffeinate

Keeps the Mac awake with `caffeinate -i`. The screen can still turn off. It has no UI and no tools: `pi-sano` draws a coffee cup in the footer, and a click switches it on and off.

It is off when Pi starts, stays on through `/new` and `/reload`, and ends with Pi, even when Pi is killed. On other systems than macOS it does nothing.

Link this folder to `~/.pi/agent/extensions/pi-caffeinate`. `common/link.sh` in dotfiles does it.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Does |
| --- | --- |
| `caffeinate:rpc:get` | Answers whether it is on |
| `caffeinate:rpc:toggle` | Switches it, and answers with the new state |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data: Caffeinate }` or `{ success: false, error }`. `caffeinate:ready` means a session opened. `Caffeinate` is described in `src/api.ts`.
