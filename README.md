# pi-plugins

Plugins for the Pi coding agent. Each folder is a Pi package of its own, with its own README.

## Ours

| Plugin | Does |
|---|---|
| `pi-sano` | The whole UI: text box, footer, tool calls in the chat, sidebar and popups. The only one that draws anything |
| `pi-context` | What fills the context window, and tokens, cache, speed and cost |
| `pi-git` | Branch, uncommitted files and their diffs |
| `pi-links` | GitHub, Jira, Linear and Notion links from the conversation |
| `pi-recap` | A one-sentence recap of what the agent has been doing |
| `pi-quota` | What is left of each provider's plan |
| `pi-shells` | Moves slow commands to the background |
| `pi-stash` | Puts what you typed aside, and brings it back |
| `pi-caffeinate` | Keeps the Mac awake |
| `pi-btw` | Parallel side conversation with follow-ups and read-only repo tools |
| `pi-mcp-local` | Loads untracked per-project MCP servers from `.pi/mcp.local.json` |
| `pi-memory` | Memory across sessions in Markdown files: a `memory` tool, and the profile files in the system prompt |

`pi-context`, `pi-git`, `pi-links`, `pi-recap`, `pi-quota`, `pi-caffeinate` and `pi-btw` have no UI and tell the model nothing. They and `pi-shells` serve plain data over Pi's event bus, described in each `src/api.ts`. `pi-sano` shows it, and hides the section of a plugin that is not installed.

## Other people's

They are Git submodules, pinned to a commit.

| Plugin | Does |
|---|---|
| [`pi-claude-code`](https://github.com/earendil-works/pi-claude-code) | Claude models on a Pro or Max plan, through the Claude CLI |
| [`pi-subagents`](https://github.com/tintinweb/pi-subagents) | Subagents. Its agents and settings are in dotfiles, in `common/pi/` |

To move one to another release:

```sh
git -C pi-subagents fetch --tags
git -C pi-subagents checkout v0.28.0 # The release you want.
~/dotfiles/common/link.sh            # Installs what it depends on.
git commit -m "chore: update pi-subagents" pi-subagents
```

## Install

```sh
git submodule update --init
~/dotfiles/common/link.sh
```

`link.sh` links each plugin into `~/.pi/agent/extensions`, where Pi finds it, and installs what `pi-quota` and `pi-subagents` depend on. A new plugin needs a line there. After a change, type `/reload` in Pi.

To try one without linking it: `pi -e ./pi-sano`.

## Working on them

- Only `pi-sano` draws, and it adds nothing to the model's context. Only `pi-memory` adds a tool, and `pi-shells` replaces `bash`.
- Prefer Pi's public extension API. What relies on its private code is in `pi-sano/src/host`.
- Avoid runtime dependencies. Pi's own packages are peer dependencies.
- Run `npm test` in the plugin's folder before committing. The tests expect Pi from Homebrew.
