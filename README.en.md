# dsh-model-autostart

Auto-start the **dsh-model** engine (CLIProxyAPI) and its bridge daemon when dsh boots — for
environments without systemd (proot / Docker container / WSL without init / Termux).

One package, works on macOS / Linux / Windows. Only requires **dsh** and **dsh-model** installed.

[中文](README.md) · [Install](#install) · [Compatibility](#compatibility) · [Why](#why-it-exists)

## Why it exists

dsh-model officially manages its services with systemd (systemd-user / launchd / Windows
service). Without systemd:

- `dsh-model setup` fails at `systemctl daemon-reload` with `spawn systemctl ENOENT`
- The plugin's own `autoSetup()` only runs when never configured before
- The engine process is unmonitored and dies whenever dsh exits

Result: after every device or App restart, the engine and bridge are dead — the model source,
usage and login in the settings page are all unavailable.

## What it does

4 seconds after dsh boots, it checks both services and starts what is missing; then patrols
every 2 minutes. Running services are never restarted (HTTP port probe first).

- Engine: `http://127.0.0.1:<port from engine.yaml>/v1/models`
- Bridge: `http://127.0.0.1:<port from bridge.json>/status`

## Compatibility

No hardcoded local paths, ports or platforms:

| Item | How it resolves |
| --- | --- |
| dsh-model CLI | `$DSH_MODEL_BIN` → each profile's `node_modules/dsh-model/bin/dsh-model.js` → module resolution → cwd |
| node interpreter | `process.execPath` (dsh itself runs on node) |
| engine binary | `$DSH_MODEL_HOME/engine/current/cli-proxy-api`; falls back to the newest under `versions/` |
| Windows | uses `cli-proxy-api.exe` automatically |
| engine port | read from `engine.yaml` `server.port` |
| bridge port & secret | read from `bridge.json` |

Supports macOS / Linux / Windows; arm64 and x64 (depends on whether dsh-model ships that
platform's engine package).

`$DSH_MODEL_HOME` prefers the env var, otherwise probes both `~/.dsh-model` and
`$DSH_HOME/dsh-model` (1.0.2 added the latter — works when dsh-model lives under `$DSH_HOME`).

## Prerequisites

1. dsh-model installed, and `setup` ran with `DSH_MODEL_SERVICE=none` (required without systemd)
2. The engine binary exists (`$DSH_MODEL_HOME/engine/current/cli-proxy-api` or under `versions/<ver>/`)
3. `engine.yaml` exists under `$DSH_MODEL_HOME`

## Install

### Plugin page one-click (simplest)

Open the plugin page of `dsh web` → "Add plugin", enter:

```
github:389377616/dsh-model-autostart
```

**Restart the engine** after install. CLI equivalent:

```bash
dsh plugin add github:389377616/dsh-model-autostart
```

### Manual install

Place the whole directory anywhere, then:

```sh
PKG=~/dsh-model-autostart
NM=$DSH_HOME/profiles/web/node_modules
ln -sfn "$PKG" "$NM/dsh-model-autostart"
node -e "
const fs=require('fs'),p='$DSH_HOME/profiles/web/package.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
j.dependencies['dsh-model-autostart']='link:'+'$PKG';
if(!j.dsh.profile.bundles.includes('dsh-model-autostart'))j.dsh.profile.bundles.push('dsh-model-autostart');
fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n');
console.log('registered');
"
```

**Restart the engine**, wait 10s, verify:

```sh
node -e "fetch('http://127.0.0.1:8317/v1/models').then(r=>console.log('engine',r.status)).catch(()=>console.log('engine DOWN'))"
```

Confirm it is in the plugin tree:

```sh
dsh --profile web --dump-config | grep -A1 autostart
```

## Disabling

```sh
DSH_MODEL_NO_AUTOSTART=1 dsh web
```

Or remove `dsh-model-autostart` from the profile's `bundles`.

## Known limits

- It only starts services; a crash is repaired at the next 2-minute patrol
- Does not handle dsh version probe warnings from `models sync`
- No models usually means the upstream is not logged in — unrelated to this plugin
