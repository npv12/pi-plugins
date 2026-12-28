# pi-plugins

Local Pi Coding Agent plugins, kept in their own git repository.

Each subdirectory is a self-contained Pi package.

- `pi-quiet/` — Quiet fullscreen UI extension (Phase 1, UI-only).

## Layout

```text
pi-plugins/
└── pi-quiet/
    ├── package.json        # Pi package manifest
    ├── src/                # Extension source
    ├── themes/             # Bundled Pi theme(s)
    └── test/               # Node unit tests
```

## Using a plugin with Pi

Dotfiles linking (`common/link.sh`) links each plugin directory into
`~/.pi/agent/extensions/<plugin>`. Pi auto-discovers `package.json` in that
directory.

Manual one-off:

```sh
pi -e ~/dotfiles/pi-plugins/pi-quiet
```

## Conventions

- Keep plugins UI-only unless a model-facing capability is deliberate and documented.
- Prefer public Pi extension APIs; document any fullscreen layout hooks used.
- No runtime dependencies unless necessary; use Pi-supplied packages as peer deps.
- Run unit tests before committing: `node --experimental-strip-types --test test/*.test.ts`.
