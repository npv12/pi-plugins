# pi-git

Branch, uncommitted files and their diffs, for other Pi extensions to show. It has no UI, no tools and no prompt text, and only reads. `pi-sano` draws it.

## Install

Link the folder to `~/.pi/agent/extensions/pi-git`.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Answers |
| --- | --- |
| `git:rpc:get` | `Git`, checked now |
| `git:rpc:diff` with a `file` from `Git` | Its diff against the last commit, as text |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data }` or `{ success: false, error }`.

| Event | Means |
| --- | --- |
| `git:ready` | A session opened. Questions sent before it get no answer, so ask again |
| `git:changed` | Carries the new `Git` |

`Git` is described in `src/api.ts`. Nothing runs until someone asks. After that, it checks again after tool calls and runs.
