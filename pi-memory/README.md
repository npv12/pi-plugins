# pi-memory

Markdown memory for Pi. It keeps the files of
[opencode-memory-md](https://github.com/npv12/opencode-plugins/tree/main/packages/memory-md), with a smaller `memory` tool, a new search and a new way to read long files.

## The tool

| Action | Does |
|---|---|
| `search` | Finds entries in daily logs and project files by words, in a `period` if given |
| `read` | Reads a file, or one `entry` of a long one |
| `update` | Adds `content` as an entry. With `append: false`, replaces `oldString` with `newString` |

`type` says which file: `daily`, `project`, `user` or `memory`. `IDENTITY.md` is yours to change.

## Files

They live in `~/.pi/agent/memory`, a Git repository of its own. `PI_MEMORY_DIR` points it elsewhere, for tests.

| File | Holds | In every session |
|---|---|---|
| `MEMORY.md` | Principles that apply everywhere | Yes |
| `USER.md` | Who the user is and what they prefer | Yes |
| `IDENTITY.md` | Who the agent is | Yes |
| `project/<name>.md` | Lasting knowledge about one project | No, searched or read |
| `daily/YYYY-MM-DD.md` | Log of work done | No, searched or read |

An entry starts with `<!-- YYYY-MM-DD HH:MM:SS -->`. Every change is a commit of that one file.
A project is named after its repository, also from a subfolder or a worktree.

## Search

SQLite full-text search (bm25), with recent entries ranked up to 1.5 times higher. The index is built in memory at
the first search and follows changes to the files, so nothing is stored and there is no model to load.

It matches words, not meaning: "sign-in" does not find "login".

Compared on 108 past OpenCode searches after which the agent opened a memory file; a hit is that file:

| | First result | In the first 5 | In the first 10 |
|---|---|---|---|
| Embeddings (opencode-memory-md) | 44% | 69% | 78% |
| This plugin | 50% | 81% | 86% |

The model is also told where the files are, so it can look through them with `rg` or `git log`. That is read-only by
instruction, not enforced. It complements search: on the same 108 searches, the file with the most matching lines was
the right one 7% of the time.

## Code

- `index.ts`: registers the tool and adds the profile files to the system prompt
- `instructions.ts`: what the model is told
- `actions.ts`: one function per action
- `search.ts`, `store.ts`, `git.ts`: the index, the files, the commits
- `entries.ts`: the entry format
- `project.ts`: which project a folder belongs to

Run the tests with `npm test`.
