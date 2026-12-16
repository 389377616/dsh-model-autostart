# dsh-model-autostart

在没有 systemd 的环境（proot / Docker 容器 / WSL 无 init / Termux）里，让 **dsh-model** 的
引擎（CLIProxyAPI）和 bridge 守护进程随 dsh 启动自动拉起，不用每次手动跑脚本。

一份包，macOS / Linux / Windows 通用。只要求装了 **dsh** 和 **dsh-model**。

[English](README.en.md) · [安装](#安装) · [兼容性](#兼容性) · [原理](#为什么需要它)

## 为什么需要它

dsh-model 官方用 systemd 管理服务（systemd-user / launchd / Windows 服务）。这些环境没有
systemd 时：

- `dsh-model setup` 会在 `systemctl daemon-reload` 处报 `spawn systemctl ENOENT` 然后中止
- 插件自身的 `autoSetup()` 只在「从未配置过」时执行，已配置好就跳过
- 引擎进程不受任何东西监管，dsh 一退出就被回收

结果：每次重启设备或重启 App，引擎和 bridge 都是死的，设置页里模型来源、用量、登录全不可用。

## 它做什么

dsh 启动 4 秒后检查两个服务，不在就拉起来；之后每 2 分钟巡检一次。
已在运行的不会重复启动（先探测 HTTP 端口）。

- 引擎：`http://127.0.0.1:<engine.yaml 里的 port>/v1/models`
- bridge：`http://127.0.0.1:<bridge.json 里的 port>/status`

## 兼容性

不写死任何本机路径、端口、平台：

| 项目 | 怎么找 |
| --- | --- |
| dsh-model 命令行 | `$DSH_MODEL_BIN` → 各 profile 的 `node_modules/dsh-model/bin/dsh-model.js` → 模块解析 → 当前目录 |
| node 解释器 | `process.execPath`（dsh 自己就是 node 跑的） |
| 引擎二进制 | `$DSH_MODEL_HOME/engine/current/cli-proxy-api`，软链断了退回 `versions/` 里版本号最高的 |
| Windows | 自动改用 `cli-proxy-api.exe` |
| 引擎端口 | 读 `engine.yaml` 的 `server.port` |
| bridge 端口/密钥 | 读 `bridge.json` |

支持 macOS / Linux / Windows；arm64 与 x64 都行（只看 dsh-model 自己装没装对应平台的引擎包）。

`$DSH_MODEL_HOME` 优先取环境变量，否则依次探测 `~/.dsh-model` 与 `$DSH_HOME/dsh-model`
两个位置（1.0.2 起支持后者 —— dsh-model 装在 `$DSH_HOME/dsh-model` 时插件能正确找到引擎）。

## 前置条件

1. 已安装 dsh-model，且 `setup` 用 `DSH_MODEL_SERVICE=none` 跑过（没有 systemd 的环境必须这样）
2. 引擎二进制存在（`$DSH_MODEL_HOME/engine/current/cli-proxy-api` 或 `versions/<ver>/` 下）
3. `$DSH_MODEL_HOME/engine.yaml` 存在

## 安装

### 插件页一键装（最简单）

打开 `dsh web` 的插件页 →「添加插件」，输入：

```
https://github.com/389377616/dsh-model-autostart/releases/latest/download/dsh-model-autostart.tgz
```

> release 压缩包直链走普通 HTTPS 下载，不依赖 git——被 TLS 指纹
> 过滤的网络里也能装（`github:` 源要求宿主用 git 连 GitHub，会超时）。

装完**重启引擎**。命令行等效：

```bash
dsh plugin add https://github.com/389377616/dsh-model-autostart/releases/latest/download/dsh-model-autostart.tgz
```

### 手动装

把整个目录放到任意位置，然后：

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
console.log('已注册');
"
```

装完**重启引擎**，等 10 秒验证：

```sh
node -e "fetch('http://127.0.0.1:8317/v1/models').then(r=>console.log('engine',r.status)).catch(()=>console.log('engine DOWN'))"
```

确认插件进了插件树：

```sh
dsh --profile web --dump-config | grep -A1 autostart
```

## 关闭

```sh
DSH_MODEL_NO_AUTOSTART=1 dsh web
```

或从 profile 的 `bundles` 里删掉 `dsh-model-autostart`。

## 已知限制

- 只负责「拉起来」，崩溃后最多 2 分钟巡检补回
- 不处理 `models sync` 的 dsh 版本探测告警
- 没有模型是因为还没登录上游，跟本插件无关
