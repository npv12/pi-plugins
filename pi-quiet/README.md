# Pi Quiet UI

A keyboard-first fullscreen UI for Pi Coding Agent. Quiet adds a low-chrome top bar, a compact composer and footer, and a full-height right-hand session inspector with **Overview**, **Activity**, and **Resources** views.

This is a **UI-only** extension. It registers no tools, injects no prompts, and changes no model-facing schema. The only model-affecting actions are explicit: switching model/reasoning, toggling tools, inserting a skill command into the draft, and manual compaction (which is confirmed first).


## Requirements

- Pi **1.12.0** (tested). The sidebar docks by wrapping the fullscreen viewport's `layoutRoot`; this is the same compatibility surface used by Slate. In regular TUI mode the extension falls back to the public header/footer/editor/tool-renderer surfaces and the sidebar is unavailable.
- A truecolor or 256-color terminal is recommended.
- No third-party runtime dependencies.

## Install locally

The dotfiles setup links this package into Pi's global extension directory:

```sh
ln -s ~/dotfiles/pi-plugins/pi-quiet ~/.pi/agent/extensions/pi-quiet
```

Or load it for one invocation:

```sh
pi -e ~/dotfiles/pi-plugins/pi-quiet
```

Select the bundled theme once (or keep the dotfiles `common/pi/settings.json` linked):

```json
{
  "tuiMode": "fullscreen",
  "theme": "quiet-mocha",
  "quietStartup": true
}
```

`quiet-mocha` uses the Quiet/Mocha palette: background `#1e1e2e`, panel `#181825`, foreground `#cdd6f4`, muted `#9299b1`, separator `#343548`, accent `#cba6f7`, success `#a6e3a1`, error `#f38ba8`, warning `#f9e2af`.

`/quiet theme` applies the bundled theme from inside Pi.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+I` | Show + focus inspector, focus it when visible, or hide it when focused |
| `Ctrl+Shift+V` | Cycle verbosity: Quiet → Folded → Full |
| `Ctrl+O` | Native Pi tool expansion (used in Full verbosity) |
| `Ctrl+T` | Native Pi thinking visibility |
| `Ctrl+L` | Native Pi model selector (Quiet also has its own picker) |
| `Ctrl+P` / `Shift+Ctrl+P` | Native Pi model cycle |
| `Shift+Tab` | Native Pi reasoning-level cycle |
| `Esc` | Leave inspector focus (or close an overlay) |

When the inspector is focused: `↑/↓` move rows, `←/→` or `Tab` switch views, `Enter` activates the selected row, `PgUp/PgDn` scroll, and `Esc` returns to the composer. Mouse clicks and wheel scrolling work too; clicking the top-right `▥`/`▢` or the sidebar `×` toggles the inspector.

## Commands

| Command | Action |
| --- | --- |
| `/quiet` or `/quiet help` | Shortcut/command reference overlay |
| `/quiet status` | One-line UI + context summary |
| `/quiet verbosity quiet\|folded\|full` | Set display verbosity |
| `/quiet sidebar on\|off\|focus\|toggle` | Control the inspector |
| `/quiet models` | Pick a configured/scoped model (blocked while Pi is running) |
| `/quiet thinking` | Pick a supported reasoning level for the active model |
| `/quiet tools` | Toggle active tools (`Space`/`Enter`) |
| `/quiet skills` | Browse skills with preview; `Enter` inserts `/skill:name ` into the draft without sending |
| `/quiet diff` | Read-only git diff inspector |
| `/quiet compact` | Confirm and run manual compaction |
| `/quiet theme` | Apply the bundled `quiet-mocha` theme |

## View behavior

- **Quiet** (default): hides successful tool calls and tool output; assistant prose, errors, and warnings remain visible.
- **Folded**: one compact line per tool call plus a short result/duration line; errors stay expanded as one red line.
- **Full**: delegates to Pi's native tool renderers, with the full args/results available.

The display verbosity is local UI state and is persisted to `<agent-dir>/pi-quiet.json`. It never changes session history or model context.

## Inspector

### Overview
- Active model and provider; reasoning level picker restricted to levels the model actually supports.
- Context meter using Pi's real `ctx.getContextUsage()`; token details label the system/message/tool-schema split as approximate (chars/4 heuristic).
- Session usage: input breakdown (uncached + cache read + cache write), output, cost, throughput when Pi recorded reply durations, and cache-hit rate.
  - **Cache hit rate denominator** = `cacheRead / (uncachedInput + cacheRead + cacheWrite)`. Missing provider fields show `—`, never invented zeroes.
  - Throughput uses assistant replies with a provider-recorded duration; aborted/error replies are excluded.
- Workspace Git branch and changed-file count from `git status --porcelain`; this is separate from agent edits. Clicking opens the read-only diff inspector.
- Output verbosity segmented control.

### Activity
- Current run state, recent tool calls with status/duration, expandable args/output details, pending-queue state, and conversation-tree summary. Use Pi's native `/tree`, `/fork`, and `/clone` commands when idle.

### Resources
- Enabled-tools picker via `pi.getActiveTools()`/`pi.setActiveTools()`.
- Loaded skills/prompts/extension commands from `pi.getCommands()`.
- MCP servers from `pi.getMcpServers()` are shown as **registered/configured**, not claimed as connected; use `/mcp` for live connection state.
- Project instructions detected from `AGENTS.md`/`CLAUDE.md` (and global `AGENTS.md`).

## Display details

- The Quiet theme plus a display-only markdown transformer turns user prompts into a quoted block so they render with a subtle accent rule. The original user message is unchanged in the session.
- The composer extends Pi's `CustomEditor`, preserving existing app shortcuts, paste/IME, Shift+Enter, history, and autocomplete.
- The sidebar hides automatically below 96 terminal columns (narrow focus mode); the config value is preserved.
- Extension UI state lives at `<agent-dir>/pi-quiet.json`; remove it to reset all Quiet preferences.

## Compatibility notes

- **No Pi core changes** and no fork of Slate. The fullscreen split uses Pi's existing viewport `layoutRoot`/`setLayoutRoot` API (the `layoutRoot` field is an internal-compatibility hook, documented here because it is the only way to dock a persistent right sidebar today). If Pi changes that hook, the extension falls back to normal fullscreen with the sidebar unavailable rather than crashing or modifying core.
- Attribution: the sidebar-docking approach was informed by [Slate](https://pi.dev/packages/pi-slate) (MIT, Gagan Devagiri); the tool summary ideas are informed by [pi-quiet](https://pi.dev/packages/pi-quiet) (MIT, subaud-tools). No Slate code was copied wholesale.
- Regular (non-fullscreen) TUI: top bar/sidebar are not shown; footer, composer, tool rendering, overlays, and `/quiet` still work.

## Known limitations (Phase 1)

- Full-word tool grouping like Slate's collapsible tool groups is not implemented; Quiet/Folded render per-call rows via the public tool renderer API.
- Sidebar resize by mouse drag is not implemented; width is a persisted percentage (default 24%, clamped 26–36 columns).
- Built-in Pi thinking-block visibility is controlled natively (`Ctrl+T` / `hideThinkingBlock`); Quiet does not rewrite thinking content.
- Model switching, reasoning changes, and compaction are blocked while a run is in flight to avoid changing the active request; retry after it settles.
- Provider quota/usage endpoints, subagents, memory, sandbox, and browser integrations are **not** part of Phase 1.

## Tests

```sh
cd ~/dotfiles/pi-plugins/pi-quiet
node --experimental-strip-types --test test/*.test.ts
```

Unit tests cover usage/cache denominators, missing usage, throughput filtering, approximate context breakdown, sidebar width/narrow behavior, verbosity toggles, config parsing, and tool summaries. A fullscreen smoke test was run with real Pi 1.12.0 at wide and narrow widths.
