# pi-mcp-local

Loads personal, untracked per-project MCP servers from `<project>/.pi/mcp.local.json` using Pi's public `pi.registerMcpServer()` API. No UI, no tools, no runtime dependencies.

Useful in repositories where `.pi/mcp.json` is tracked in Git so personal MCP servers (such as Grafana or OpenSearch) stay out of `git status`.

## Format

Uses the exact same `mcpServers` JSON shape as Pi's `mcp.json`:

```json
{
  "mcpServers": {
    "grafana": {
      "command": "mcp-grafana",
      "env": {
        "GRAFANA_URL": "http://172.30.240.2:8080/grafana",
        "GRAFANA_SERVICE_ACCOUNT_TOKEN": "grafana-broker"
      }
    }
  }
}
```

- Only loads when the project is trusted (`ctx.isProjectTrusted()`), matching `.pi/mcp.json`.
- Any server defined with the same name in `.pi/mcp.json` takes precedence (Pi's built-in rule).
- Entries with `"enabled": false` are skipped.

## Install

Link this folder to `~/.pi/agent/extensions/pi-mcp-local`. `common/link.sh` in dotfiles does it.
