#!/usr/bin/env node
// upstream-sync.mjs — 上游联动/跟新：把 upstream 上「我们还没有的提交」按路径分类，
// 产出一份可执行的 triage 报告（哪些是便携的真修复、哪些是 3.x 专属架构改动）。
//
// 设计约束（为什么这样写）：
//   1. 零依赖：只用 node:child_process / node:fs / node:path，随仓库走、换机可跑。
//   2. 不写任何契约计数：只读 git、只写报告；228 ops / 38 命令 / 29 路由 一个都不动。
//   3. 代理与 git 后端走环境变量，不硬编码机器路径/端口：
//        UPSTREAM_PROXY=http://127.0.0.1:7890  ./scripts/upstream-sync.mjs --fetch
//   4. 默认不联网：只分析本地已有的 origin/main 引用；加 --fetch 才拉取。
//
// 用法：
//   node scripts/upstream-sync.mjs                 # 分析本地 origin/main（不联网）
//   node scripts/upstream-sync.mjs --fetch         # 先 git fetch 再分析
//   node scripts/upstream-sync.mjs --out docs/upstream-sync/reports/2026-12-03.md
//   node scripts/upstream-sync.mjs --json          # 机器可读输出（供 CI / 其它脚本消费）
//   node scripts/upstream-sync.mjs --upstream upstream/main --limit 300
//
// 退出码：0 正常；2 上游引用不可用（提示 --fetch）；1 其它异常。

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')

// ── 参数解析 ────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const a = { fetch: false, json: false, upstream: 'origin/main', limit: 500, out: null }
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i]
    if (t === '--fetch') a.fetch = true
    else if (t === '--json') a.json = true
    else if (t === '--upstream') a.upstream = argv[++i]
    else if (t === '--limit') a.limit = Math.max(1, parseInt(argv[++i], 10) || 500)
    else if (t === '--out') a.out = argv[++i]
    else if (t === '-h' || t === '--help') { printHelp(); process.exit(0) }
    else { console.error('未知参数: ' + t); printHelp(); process.exit(1) }
  }
  return a
}
function printHelp() {
  console.error('用法: node scripts/upstream-sync.mjs [--fetch] [--json] [--upstream <ref>] [--limit N] [--out <file>]')
}

// ── git 封装 ────────────────────────────────────────────────────────────────
function git(args, { allowFail = false } = {}) {
  try {
    return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  } catch (e) {
    if (allowFail) return null
    throw e
  }
}

// fetch 时把后端/代理从环境变量注入，保持脚本可移植（不写死机器端口）
function fetchUpstream(upstream) {
  const remote = upstream.split('/')[0]
  const opts = ['-c', 'http.sslBackend=openssl', '-c', 'http.version=HTTP/1.1']
  if (process.env.UPSTREAM_PROXY) opts.push('-c', 'http.proxy=' + process.env.UPSTREAM_PROXY)
  // 浅克隆仓库要 --deepen，否则 origin/main 历史不全；普通仓库 --depth 无副作用
  const args = [...opts, 'fetch', '--deepen=500', remote]
  console.error('[upstream-sync] git ' + args.join(' '))
  git(args)
}

// ── 分类：把每个提交触碰的顶层路径归到类别，并给一个 primary ────────────────
// 注意 upstream 3.x 的目录与我们不同：它的 Python 包在 `blender/`（对应本仓库 `runtime/py/`），
// TS 后端在 `runtime/`，宿主在 `src/`；另有 shared/native/extension/tools 等。这里按「语义」归类，
// 并标注哪些类别在本仓库有对应物（CORE，可能便携）、哪些没有（TOOLING / 仅 3.x 专属）。
const PREFIX_CATEGORY = [
  ['addon/', 'addon'],        // → 本仓库 addon/
  ['runtime/', 'runtime'],    // → 本仓库 runtime/（TS 后端）
  ['blender/', 'py'],         // → 本仓库 runtime/py/（Python 包，路径名不同、语义同）
  ['src/', 'host'],           // → 本仓库 src/（宿主）
  ['shared/', 'shared'],      // → 本仓库 shared 逻辑（若有）
  ['contracts/', 'contracts'],// → 本仓库 contracts/
  ['config/', 'config'],      // → 本仓库 config/
  ['native/', 'native'],      // 原生模块（本仓库可能无对应物）
  ['extension/', 'extension'],// 编辑器扩展（本仓库可能无对应物）
  ['tools/', 'tools'],        // 开发工具（非运行时代码）
  ['scripts/', 'scripts'],    // 构建/CI 脚本
  ['.github/', 'ci'],
  ['openspec/', 'openspec'],  // 规格文档（非代码）
  ['tests/', 'tests'],
  ['docs/', 'docs'],
  ['skills/', 'skills'],
]
// primary 优先级：越靠前越「值得先看」（真修复通常落在这几类代码）
const PRIMARY_ORDER = ['addon', 'py', 'runtime', 'host', 'shared', 'contracts', 'config',
  'native', 'extension', 'tools', 'scripts', 'ci', 'tests', 'openspec', 'docs', 'skills', 'root', 'other']
// 本仓库有对应物、可能「便携移植」的代码类别
const CORE_CATS = ['addon', 'py', 'runtime', 'host', 'shared', 'contracts', 'config']
// 纯文档/规格：fix 若只碰这些，说明不是代码修复
const NONCODE_CATS = ['docs', 'openspec', 'skills']

function categoryOf(file) {
  const f = file.replace(/\\/g, '/')
  for (const [pre, cat] of PREFIX_CATEGORY) if (f.startsWith(pre)) return cat
  if (!f.includes('/')) return 'root' // 根目录文件：package.json / AGENTS.md / README ...
  return 'other'
}
function primaryOf(cats) {
  for (const c of PRIMARY_ORDER) if (cats.has(c)) return c
  return 'other'
}

// ── 读取 upstream 上「不在 HEAD 里」的提交 + 每个提交触碰的文件 ──────────────
// 单次 git log（--name-only）避免 N 次子进程。
function readCommits(upstream, limit) {
  const range = [`HEAD..${upstream}`]
  // --no-merges：合并提交只是聚合，triage 看原子提交更有意义
  const fmt = '@@@%h|%ad|%s'
  const raw = git(['log', '--no-merges', `--pretty=format:${fmt}`, '--date=short', '--name-only', ...range])
  const commits = []
  let cur = null
  for (const line of raw.split('\n')) {
    if (line.startsWith('@@@')) {
      if (cur) commits.push(cur)
      const [h, date, ...rest] = line.slice(3).split('|')
      cur = { hash: h, date, subject: rest.join('|'), files: [] }
    } else if (line.trim() && cur) {
      cur.files.push(line.trim())
    }
  }
  if (cur) commits.push(cur)
  // 补类别
  for (const c of commits) {
    const cats = new Set(c.files.map(categoryOf))
    c.categories = [...cats].sort((a, b) => PRIMARY_ORDER.indexOf(a) - PRIMARY_ORDER.indexOf(b))
    c.primary = primaryOf(cats)
    c.subject = c.subject.replace(/\|/g, '/')
  }
  return commits.slice(0, limit)
}

// 便携候选：fix 类提交，且动到本仓库有对应物的代码类别（CORE），并且不是纯文档/规格改动。
// 命中只表示「值得优先人工 review 是否同语义可移植」，不等于可直接搬（3.x 架构重写仍需逐一核对）。
function isPortableCandidate(c) {
  const isFix = /^(fix|hotfix)[(:]/i.test(c.subject) || /: fix\b/i.test(c.subject)
  const touchesCore = c.categories.some((x) => CORE_CATS.includes(x))
  const onlyNonCode = c.categories.length > 0 && c.categories.every((x) => NONCODE_CATS.includes(x))
  return isFix && touchesCore && !onlyNonCode && c.files.length > 0
}

// ── 报告 ────────────────────────────────────────────────────────────────────
function buildReport(a, info, commits) {
  const hist = {}
  for (const c of commits) for (const cat of c.categories) hist[cat] = (hist[cat] || 0) + 1
  const histLine = PRIMARY_ORDER.filter((c) => hist[c]).map((c) => `${c}=${hist[c]}`).join('  ')
  const cands = commits.filter(isPortableCandidate)

  const L = []
  L.push('# 上游联动报告 · ' + info.date)
  L.push('')
  L.push('- 本地分支：`' + info.branch + '` @ `' + info.head + '`')
  L.push('- 上游：`' + a.upstream + '` @ `' + info.upstreamTip + '`')
  L.push('- 上游领先我们：**' + info.ahead + '** 个提交（本报告列前 ' + commits.length + ' 个非合并提交）')
  L.push('- 我们领先上游：' + info.oursAhead + ' 个提交')
  L.push('- 浅克隆：' + (info.shallow ? '是（历史可能不全，必要时 `--fetch` 加深）' : '否'))
  L.push('')
  L.push('## 按路径分类（触达该类的提交数，可重叠）')
  L.push('')
  L.push('`' + (histLine || '（无）') + '`')
  L.push('')
  L.push('## 便携候选（fix 类 · 动到本仓库有对应物的代码，且非纯文档）——优先人工 review')
  L.push('')
  if (!cands.length) {
    L.push('_本窗口内没有自动判定的便携 fix；请看下面全量清单人工挑。_')
  } else {
    L.push('| hash | 日期 | 主类 | 主题 |')
    L.push('|---|---|---|---|')
    for (const c of cands) L.push(`| \`${c.hash}\` | ${c.date} | ${c.primary} | ${c.subject} |`)
    L.push('')
    L.push('> 类别映射：upstream `blender/`＝本仓库 `runtime/py/`；`runtime/`＝TS 后端；`src/`＝宿主。')
    L.push('> caveat：3.x 的 alpha-2c 架构重写（JobStore/ProcessSupervisor/engine context）与 3.1 专属模块')
    L.push('> （如 `_paths_live.py`、Gateway 39877、`native/`、`extension/`）在本仓库无对应物，不能整段搬；')
    L.push('> 「命中」只代表值得优先核对是否同语义可移植，实际是否适用必须对两侧代码逐行验证。')
  }
  L.push('')
  L.push('## 全量清单（上游领先我们的非合并提交）')
  L.push('')
  L.push('| hash | 日期 | 类 | 主题 |')
  L.push('|---|---|---|---|')
  for (const c of commits) L.push(`| \`${c.hash}\` | ${c.date} | ${c.categories.join(',')} | ${c.subject} |`)
  L.push('')
  L.push('---')
  L.push('_本报告由 `scripts/upstream-sync.mjs` 生成，只读 git，不修改任何契约计数。_')
  return L.join('\n') + '\n'
}

// ── main ────────────────────────────────────────────────────────────────────
function main() {
  const a = parseArgs(process.argv.slice(2))

  if (a.fetch) fetchUpstream(a.upstream)

  const upstreamTip = (git(['rev-parse', '--short', a.upstream], { allowFail: true }) || '').trim()
  if (!upstreamTip) {
    console.error('[upstream-sync] 找不到上游引用 `' + a.upstream + '`。先运行：')
    console.error('  UPSTREAM_PROXY=http://127.0.0.1:7890 node scripts/upstream-sync.mjs --fetch')
    process.exit(2)
  }
  const head = (git(['rev-parse', '--short', 'HEAD']) || '').trim()
  const branch = (git(['rev-parse', '--abbrev-ref', 'HEAD']) || '').trim()
  const ahead = parseInt((git(['rev-list', '--count', `HEAD..${a.upstream}`]) || '0').trim(), 10) || 0
  const oursAhead = parseInt((git(['rev-list', '--count', `${a.upstream}..HEAD`]) || '0').trim(), 10) || 0
  const shallow = fs.existsSync(path.join(REPO_ROOT, '.git', 'shallow'))
  const date = new Date().toISOString().slice(0, 10)
  const info = { head, branch, upstreamTip, ahead, oursAhead, shallow, date }

  const commits = readCommits(a.upstream, a.limit)

  if (a.json) {
    const hist = {}
    for (const c of commits) for (const cat of c.categories) hist[cat] = (hist[cat] || 0) + 1
    process.stdout.write(JSON.stringify({ info, histogram: hist, portableCandidates: commits.filter(isPortableCandidate).map((c) => c.hash), commits }, null, 2) + '\n')
    return
  }

  const report = buildReport(a, info, commits)
  process.stdout.write(report)

  if (a.out) {
    const outPath = path.isAbsolute(a.out) ? a.out : path.join(REPO_ROOT, a.out)
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, report, 'utf8')
    console.error('[upstream-sync] 报告已写入 ' + outPath)
  }
}

main()
