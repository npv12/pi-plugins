# pi-stash

Puts what you typed aside, so you can ask something else first.

| | |
| --- | --- |
| `Ctrl+P` | Stash the text in the text box |
| `Ctrl+O` | Bring back the latest one. It goes below what you have typed |

Stashed texts are only in memory. They survive `/new` and `/reload`, and are gone when Pi quits.

Pi uses both keys itself and does not let extensions take them. Free them in `~/.pi/agent/keybindings.json`; the one in dotfiles does.

Link this folder to `~/.pi/agent/extensions/pi-stash`. `common/link.sh` in dotfiles does it.
