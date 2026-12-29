# pi-links

GitHub, Jira, Linear and Notion links from the conversation, for other Pi extensions to show. It has no UI, no tools and no prompt text. `pi-sano` draws it.

Titles and states of pull requests and issues come from the `gh` command, asked once per link. Without it, links have only their label.

## Install

Link the folder to `~/.pi/agent/extensions/pi-links`.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Answers |
| --- | --- |
| `links:rpc:get` | `Links`, with what is known now. Titles follow in `links:changed` |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data }` or `{ success: false, error }`.

| Event | Means |
| --- | --- |
| `links:ready` | A session opened. Questions sent before it get no answer, so ask again |
| `links:changed` | Carries the new `Links` |

`Links` is described in `src/api.ts`. Nothing runs until someone asks.
