# pi-context

What fills the context window, and tokens, cache, speed and cost, for other Pi extensions to show. It has no UI, no tools and no prompt text. `pi-sano` draws it.

## Install

Link the folder to `~/.pi/agent/extensions/pi-context`.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Answers |
| --- | --- |
| `context:rpc:get` | `Context`: usage, paths of instruction files, and loaded skills |
| `context:rpc:instruction` | `string`: the text of the instruction file at `path` |
| `context:rpc:parts` | `Part[]`: everything the model is sent, by kind, down to the text |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data }` or `{ success: false, error }`.

| Event | Means |
| --- | --- |
| `context:ready` | A session opened. Questions sent before it get no answer, so ask again |
| `context:changed` | Carries the new `Context` |

Both are described in `src/api.ts`. Nothing runs until someone asks.

Sizes are estimated from text length and scaled to the provider's total. What a provider adds itself is not visible, so it is spread over the rest.
