# pi-recap

One sentence on what the agent has been doing, for other Pi extensions to show. It has no UI, no tools and no prompt text. `pi-sano` draws it.

A port of [opencode-recap](https://github.com/npv12/opencode-plugins/tree/main/packages/recap): same triggers, limits and default model, and nearly the same prompt.

## When a recap is written

- When someone asks for one.
- By itself, between two steps of a run, once either has happened since the last one:
  - the agent wrote 10,000 characters, thinking included
  - 3 minutes passed, breaks included

Each recap covers only what is new since the previous one, which goes along for reference. Tool names and inputs are included. Their outputs are not, and of a skill you invoke only the name is. Asked for with nothing new, it covers the whole session. Nothing is written automatically until some extension has asked for `recap:rpc:get`, so subagents and `pi -p` never pay for one.

## Install

Link this folder to `~/.pi/agent/extensions/pi-recap`. `common/link.sh` in dotfiles does it.

Recaps are written by `opencode-go/hy4-flash` without thinking, whichever model you work with. To use another, create `~/.pi/agent/pi-recap.json`:

```json
{ "model": "anthropic/claude-haiku-4-5#low" }
```

The part after `#` is the thinking level and can be left out. Temporary failures are tried again three times, with a minute for each attempt.

## API

Over `pi.events`. Send a `requestId` of your own and listen for the reply before asking.

| Ask on | Does |
| --- | --- |
| `recap:rpc:get` | Answers with the latest recap, and turns automatic ones on for this session |
| `recap:rpc:generate` | Starts a new one and answers right away. The result comes as `recap:changed` |

Replies come on `<channel>:reply:<requestId>`, as `{ success: true, data: Recap }` or `{ success: false, error }`.

| Event | Means |
| --- | --- |
| `recap:ready` | A session opened. Questions sent before it get no answer, so ask again |
| `recap:changed` | Carries the new `Recap` |

`Recap` is described in `src/api.ts`. It includes every earlier recap of the session with its time.

## Different from OpenCode

- The recap is kept in the session file, outside the conversation, so it is still there after a restart. Each branch of a session has its own.
- The prompt says that long texts were shortened for it. Without that, recaps called finished work "truncated".
- Pi stores every step as its own message, so there is no need to track positions inside one.
