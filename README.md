# dsh-model-autostart

Auto-start the **dsh-model** engine (CLIProxyAPI) and its bridge daemon when dsh boots —
for environments without systemd (proot / Docker container / WSL without init / Termux).

在无 systemd 的环境（proot / Docker 容器 / WSL 无 init / Termux）里，让 **dsh-model** 的
引擎（CLIProxyAPI）和 bridge 守护进程随 dsh 启动自动拉起，不用每次手动跑脚本。

## Why it exists / 为什么需要它

dsh-model officially manages its services with systemd (systemd-user / launchd /
Windows service). Without systemd:

- `dsh-model setup` fails at `systemctl daemon-reload` with `spawn systemctl ENOENT`
- The plugin's own `autoSetup()` only runs when never configured before
- The engine process is unmonitored and dies whenever dsh exits

Result: after every device or App restart, the engine and bridge are dead — the
model source, usage and login in the settings page are all unavailable.

dsh-model 官方用 systemd 管理服务（systemd-user / launchd / Windows 服务）。这些环境
没有 systemd 时：`dsh-model setup` 会在 `systemctl daemon-reload` 处报错中止；插件自身
的 `autoSetup()` 只在「从未配置过」时执行；引擎进程不受监管，dsh 一退出就被回收。
结果：每次重启设备或重启 App，引擎和 bridge 都是死的，设置页里模型来源、用量、登录全不可用。

## What it does / 它做什么

4 seconds after dsh boots, it checks both services and starts what is missing; then
patrols every 2 minutes. Running services are never restarted (HTTP port probe first).

dsh 启动 4 秒后检查两个服务，不在就拉起来；之后每 2 分钟巡检一次。
已在运行的不会重复启动（先探测 HTTP 端口）。

- Engine: `http://127.0.0.1:<port from engine.yaml>/v1/models`
- Bridge: `http://127.0.0.1:<port from bridge.json>/status`

## Compatibility / 兼容性

No hardcoded local paths, ports or platforms:

| Item / 项目 | How it resolves / 怎么找 |
| --- | --- |
| dsh-model CLI / 命令行 | `$DSH_MODEL_BIN` → each profile's `node_modules/dsh-model/bin/dsh-model.js` → module resolution → cwd |
| node interpreter / 解释器 | `process.execPath` (dsh itself runs on node) |
| engine binary / 引擎二进制 | `$DSH_MODEL_HOME/engine/current/cli-proxy-api`；软链断了退回 `versions/` 里版本号最高的 / falls back to the newest under `versions/` |
| Windows | uses `cli-proxy-api.exe` automatically |
| engine port / 引擎端口 | read from `engine.yaml` `server.port` |
| bridge port & secret | read from `bridge.json` |

Supports macOS / Linux / Windows; arm64 and x64 (depends on whether dsh-model ships
that platform's engine package).

支持 macOS / Linux / Windows；arm64 与 x64 都行（只看 dsh-model 装没装对应平台的引擎包）。

## Prerequisites / 前置条件

1. dsh-model installed, and `setup` ran with `DSH_MODEL_SERVICE=none` (required
   without systemd)
2. The engine binary exists under `$DSH_MODEL_HOME/engine/current/` (or `versions/<ver>/`)
3. `engine.yaml` exists under `$DSH_MODEL_HOME`

`$DSH_MODEL_HOME` 优先取环境变量，否则依次探测 `~/.dsh-model` 与 `$DSH_HOME/dsh-model`
两个位置（1.0.2 起支持后者 —— dsh-model 装在 `$DSH_HOME/dsh-model` 时插件能正确找到引擎）。

## Install / 安装

```sh
# 1. Clone or extract anywhere / 解压或克隆到任意位置
git clone https://github.com/389377616/dsh-model-autostart.git ~/dsh-model-autostart

# 2. Register in the profile (offline link, no network needed) / 挂进 profile（离线软链）
PKG=~/dsh-model-autostart
NM=$DSH_HOME/profiles/web/node_modules
ln -sfn "$PKG" "$NM/dsh-model-autostart"
node -e "
const fs=require('fs'),p='$DSH_HOME/profiles/web/package.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
j.dependencies['dsh-model-autostart']='link:'+'$PKG';
if(!j.dsh.profile.bundles.includes('dsh-model-autostart'))j.dsh.profile.bundles.push('dsh-model-autostart');
fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n');
console.log('registered / 已注册');
"

# 3. Restart dsh, wait 10s, verify / 重启 dsh，等 10 秒验证
node -e "fetch('http://127.0.0.1:8317/v1/models').then(r=>console.log('engine',r.status)).catch(()=>console.log('engine DOWN'))"
```

Verify it is in the plugin tree:

```sh
dsh --profile web --dump-config | grep -A1 autostart
```

## Disabling / 关闭

```sh
DSH_MODEL_NO_AUTOSTART=1 dsh web
```

Or remove `dsh-model-autostart` from the profile's `bundles`.

或从 profile 的 `bundles` 里删掉 `dsh-model-autostart`。

## Known limits / 已知限制

- It only starts services; a crash is repaired at the next 2-minute patrol
- Does not handle dsh version probe warnings from `models sync`
- No models usually means the upstream is not logged in — unrelated to this plugin

只负责「拉起来」，崩溃后最多 2 分钟巡检补回；不处理 `models sync` 的版本探测告警；
没有模型是因为还没登录上游，与本插件无关。
