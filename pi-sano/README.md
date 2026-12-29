# pi-sano

A calm fullscreen UI for [Pi](https://pi.dev). It is the only plugin here that draws anything, and adds no tools, prompts or messages, so it costs no model context.

- **Tool calls** collapse into one box: `Read 3 files · ran 2 commands`. Click it to open, and click a row for the full call. Edits, memory, scripts, images and finished subagents are named in the same way.
- **Sidebar** with three tabs. Drag its left edge to resize it. It hides below 96 columns.
  - **Overview:** context with speed and cost, model, quota, subagents and shells.
  - **Activity:** the recap, then what was done for each prompt. Type to search names, paths, commands and output. "failed" finds failures.
  - **Resources:** links, loaded skills, and MCP servers with their state. **More details** opens the changed files, instruction files and plugins.
- **Subagents** open over the whole screen, with a box to steer them.
- **Shells** in the background open in a popup with their output and a Stop button.
- **Footer:** click the eye for the transcript, the cup to keep the Mac awake, and the last icon for the sidebar.
- **Model and Compact** can be used during a run. They apply when it ends.
- **Thinking** is changed with Pi's own shortcut, `Shift+Tab`. The footer shows the level.

## Use

| | |
| --- | --- |
| `Ctrl+Shift+I` | Move the keyboard to the sidebar and back |
| `Ctrl+Shift+A` | Search activity |
| `↑` `↓` `Enter` | Move and press, in the sidebar and in popups |
| `Tab` or `←` `→` | Change tab |
| `Ctrl+Shift+V` | Switch the transcript: low, medium, full |
| `Ctrl+Shift+O` | Open or close all tool calls |
| `Esc` or a click outside | Close a popup |

## Data from other plugins

A section is hidden when its plugin is not installed.

| Plugin | Shows |
| --- | --- |
| `pi-git` | Changed files, and their number in the footer |
| `pi-links` | Links |
| `pi-context` | Cache hit, speed, cost, context details, loaded skills, instruction files |
| `pi-quota` | Quota |
| `pi-recap` | Recap |
| `pi-shells` | Shells |
| `pi-caffeinate` | The cup in the footer |
| `@tintinweb/pi-subagents` | Subagents |

They answer over Pi's event bus with plain data, and pi-sano decides how it looks. Only their types are imported.

## Code

```
src/
  index.ts        Entry point
  app/            Startup, text box, footer, and what clicks do. `app.ts` lists all of it
  kit/            Building blocks. They know nothing about Pi sessions or plugins
  sidebar/        `tabs.ts` lists the sections; `sections/` has one file each
  dialogs/        What popups show
  subagents/      The full-screen view
  transcript/     Tool calls in the chat
  data/           The client for other plugins
  integrations/   Everything that depends on somebody else's plugin
  host/           Everything that relies on Pi internals. A Pi update breaks this first
  core/           Settings and text formatting
```

To add a section, write a function in `sidebar/sections/` that takes the `App` and returns an element, and list it in `sidebar/tabs.ts`:

```ts
export function helloSection({ getTheme }: App): Element {
  return new Stack([
    new Header(getTheme, { title: "Hello" }),
    new Body([new Paragraph(() => ["World"])]),
  ]);
}
```

`npm test` runs the tests, and `npm run typecheck` checks the types, also those of the other plugins it uses.

## Limits

- Built against Pi 1.12. Icons need a Nerd Font.
- The `pi-sano` theme is dark only, with the Catppuccin Mocha palette.
- Outside fullscreen mode there is no sidebar.
