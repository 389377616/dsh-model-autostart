// dsh-model-autostart — 在没有 systemd 的环境（proot / 容器 / WSL 无 init）里，
// dsh 启动后自动把 dsh-model 引擎 (CLIProxyAPI) 与 bridge 守护进程拉起来。
//
// 设计原则：不写死任何本机路径、端口或平台。
// - dsh-model 命令行：环境变量 DSH_MODEL_BIN → 逐个 profile 的 node_modules → 当前工作目录解析
// - node：用 process.execPath（dsh 自己就是 node 跑的），不用写死 /opt/node
// - 引擎二进制：按 platform 加 .exe，current 软链断了就退回 versions/ 里最新一份
// - 端口：从 engine.yaml / bridge.json 实际读，不假设 8317 / 18317
import { spawn } from 'node:child_process'
import { existsSync, openSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'

export const name = 'dsh-model-autostart'
export const inject = []

const IS_WIN = process.platform === 'win32'
const ENGINE_BIN_NAME = IS_WIN ? 'cli-proxy-api.exe' : 'cli-proxy-api'
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
// dsh-model 的家目录：优先 DSH_MODEL_HOME；否则在 DSH_HOME 下找 dsh-model
// （本机 dsh-model 装在 $DSH_HOME/dsh-model，不是 ~/.dsh-model）
const MODEL_HOME = process.env.DSH_MODEL_HOME || join(DSH_HOME, 'dsh-model')

/** dsh-model 的命令行入口：命令行包在哪个 profile 的 node_modules 里就找哪个 */
function findCli() {
  if (process.env.DSH_MODEL_BIN && existsSync(process.env.DSH_MODEL_BIN)) return process.env.DSH_MODEL_BIN
  const rel = join('node_modules', 'dsh-model', 'bin', 'dsh-model.js')
  const candidates = []
  // 1) 各 profile（web / tui / desktop …）都试一遍
  try {
    const profiles = join(DSH_HOME, 'profiles')
    for (const p of readdirSync(profiles)) candidates.push(join(profiles, p, rel))
  } catch {}
  // 2) 插件自己所在位置（正常安装就是在 profile 里）
  try { candidates.push(createRequire(import.meta.url).resolve('dsh-model/bin/dsh-model.js')) } catch {}
  // 3) 当前目录
  try { candidates.push(createRequire(join(process.cwd(), 'noop.js')).resolve('dsh-model/bin/dsh-model.js')) } catch {}
  for (const c of candidates) if (existsSync(c)) return c
  return null
}

/** 引擎二进制：优先 current 软链，断了就按版本号挑最新一份 */
function findEngine() {
  const dir = join(MODEL_HOME, 'engine')
  const cur = join(dir, 'current', ENGINE_BIN_NAME)
  if (existsSync(cur)) return cur
  try {
    const vers = join(dir, 'versions')
    const list = readdirSync(vers)
      .filter((v) => existsSync(join(vers, v, ENGINE_BIN_NAME)))
      .sort((a, b) => {
        const pa = a.split(/[.-]/).map(Number), pb = b.split(/[.-]/).map(Number)
        for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pb[i] ?? 0) - (pa[i] ?? 0)
        return 0
      })
    if (list[0]) return join(vers, list[0], ENGINE_BIN_NAME)
  } catch {}
  return null
}

/** 引擎端口：从 engine.yaml 里 server.port 读，读不到才用默认 */
function enginePort() {
  try {
    const y = readFileSync(join(MODEL_HOME, 'engine.yaml'), 'utf8')
    const m = y.match(/^server:\s*\n(?:[ \t]+.*\n)*?[ \t]+port:\s*(\d+)/m) || y.match(/port:\s*(\d+)/)
    if (m) return Number(m[1])
  } catch {}
  return 8317
}

/** bridge 端口与密钥：读不到就不拉起 bridge */
function bridgeConf() {
  try {
    const j = JSON.parse(readFileSync(join(MODEL_HOME, 'bridge.json'), 'utf8'))
    if (j && j.port) return { port: Number(j.port), secret: String(j.secret || '') }
  } catch {}
  return null
}

function alive(url, headers = {}) {
  return fetch(url, { headers, signal: AbortSignal.timeout(1500) })
    .then((r) => r.status > 0)
    .catch(() => false)
}

function launch(bin, args, log) {
  try {
    const fd = openSync(log, 'a')
    const child = spawn(bin, args, { detached: true, stdio: ['ignore', fd, fd], cwd: MODEL_HOME })
    child.on('error', () => {})
    child.unref()
    return child.pid
  } catch {
    return null
  }
}

let running = false

async function ensureAll() {
  if (running) return
  running = true
  try {
    const ep = enginePort()
    if (!(await alive(`http://127.0.0.1:${ep}/v1/models`))) {
      const bin = findEngine()
      if (bin) {
        const cfg = join(MODEL_HOME, 'engine.yaml')
        launch(bin, existsSync(cfg) ? ['-config', cfg] : [], join(MODEL_HOME, 'engine.stdout.log'))
        await new Promise((r) => setTimeout(r, 1200))
      }
    }
    const bc = bridgeConf()
    if (bc) {
      const h = bc.secret ? { Authorization: `Bearer ${bc.secret}` } : {}
      if (!(await alive(`http://127.0.0.1:${bc.port}/status`, h))) {
        const cli = findCli()
        if (cli) launch(process.execPath, [cli, 'bridge', 'run'], join(MODEL_HOME, 'bridge.stdout.log'))
      }
    }
  } catch {}
  running = false
}

export function apply(ctx) {
  if (process.env.DSH_MODEL_NO_AUTOSTART) return
  const boot = setTimeout(() => void ensureAll(), 4000)
  boot.unref?.()
  const timer = setInterval(() => void ensureAll(), 2 * 60 * 1000)
  timer.unref?.()
  try {
    ctx.effect?.(() => () => {
      clearTimeout(boot)
      clearInterval(timer)
    }, 'dsh-model-autostart')
  } catch {}
}

export default { name, inject, apply }
