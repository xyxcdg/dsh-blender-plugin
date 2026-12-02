# 上游联动与「跟新」机制（Upstream Linkage）

> 最新一次联动报告（192 提交逐条归类）：[reports/2026-12-02.md](reports/2026-12-02.md)。

> 一句话：我们与上游 **无共同祖先**，所以「跟新」= 持续 `git fetch` 监控 + **逐条择取修补**（选择性移植），**永不做 merge**。任何一次联动都必须保住现有的能力面（15 工具 / 38 命令 / protocol 11 / 42 路由 / 228 ops），只吸收「修真实病灶」的架构件。

---

## 0. 两仓库的关系（硬事实）

| 项 | 我们的产品线 | 上游 |
|---|---|---|
| 远端 | `origin` = `sixtysevenlf/dsh-blender-plugin`（上游）；`fork` = `xyxcdg/dsh-blender-plugin`（我们的发布仓） | — |
| 分支 | `fix/v3.0.6-hardening` @ `0732fa3` | `origin/main` @ `96b2e08` |
| 版本 | 3.0.6 | 3.1.0-alpha.x |
| 共同祖先 | **空**（`git merge-base` 无输出） | — |
| 克隆状态 | **浅克隆**（存在 `.git/shallow`） | — |

**结论：没有 merge-base ⇒ 不存在「合并上游」这条路。** 上游所有提交对我们都是「另一棵树上的改动」，只能**逐个移植 + 适配**，不能 `git merge` / `git rebase`（会把整棵 3.1 树拖进来，直接冲突且丢掉资产管线）。

> 浅克隆的正确说法：本仓库是浅克隆，默认历史被截断，`git log HEAD..origin/main` 在未 deepen 前会**少算**提交数。要做完整分诊必须先 `git fetch --deepen=500`。工具 `scripts/upstream-sync.mjs --fetch` 已内置该 deepen。

---

## 1. 「跟新」到底跟什么（判据）

不是「跟上版本号」，而是**跟上上游修掉的真实缺陷**。分诊器把每个上游提交归到 17 个类别，并按「是否 fix 型 + 是否触及核心类别」筛出**可移植候选**：

- **核心类别**（`CORE_CATS`，移植价值最高）：`addon / py / runtime / host / shared / contracts / config`
  - 上游 `blender/` = 我们的 `runtime/py/`；上游 `runtime/` = 我们的 TS 后端；上游 `src/` = 宿主侧。分诊器已按此 3.x 映射。
- **非代码类别**（`NONCODE_CATS`，不作为移植依据）：`docs / openspec / skills`
- **可移植候选判据**：subject 是 fix/修类，且触及核心类别，且不是「只动非代码」，且有实际文件变更。

---

## 2. 每次联动的固定流程

```bash
# 1) 拉取上游增量（浅克隆需 deepen；工具已处理代理与 TLS 后端）
UPSTREAM_PROXY=http://127.0.0.1:7890 node scripts/upstream-sync.mjs --fetch --limit 500 \
  --out docs/upstream-sync/reports/<YYYY-MM-DD>.md

# 2) 读报告里的「可移植候选」表；对每条候选做一次证据核对：
#    - 该改动对应的文件/函数在我们树里存在吗？
#    - 我们的实现是否已经有等价能力（有 ⇒ 标记 NOT APPLICABLE 并留证据）？
#    - 是则写一行「移植方案 + 影响面」，否则写「跳过 + 理由」。

# 3) 只对确认要移植的条目开切片：一片一提交，每片三绿。
npm run build && npm run typecheck && npm run test:unit

# 4) 推送发布仓 + 开 PR（模板 + AI 披露），永远不 push 到 origin/main。
git push fork fix/v3.0.6-hardening
```

**纪律**
- 一片一提交；每片必须 `build / typecheck / test:unit` 三绿，且 unit 通过数只增不减。
- 触及 contract 计数的变更必须同步 `scripts/sync_counts.mjs` 与文档。
- `lib/` 产物由 build 生成，不手改。
- commit 需要 trailer：`AI-Assisted: 洄 (dsh)`；PR 用 `.github/PULL_REQUEST_TEMPLATE/{bug_fix,feature,docs_update,refactor}.md` 并带披露段。

---

## 3. 能力保全红线（任何联动都不得越过）

| 计数 | 值 | 单一真源 |
|---|---|---|
| 工具面 | **15** 个 `blender_rt_*` | `src/tools/index.ts` |
| addon 命令 | **38 注册 / 39 wire**（transport-only `ping`） | `addon/dsh_blender_bridge/command_registry.py` |
| 协议 | **protocol 11**（addon 1.11） | addon `protocol_version` |
| CONTRACT_ROUTES | **29** | contracts |
| 路由 | **42**（`gen-routes OK · 42 · sha256 828e45a5b441`） | `config/routing.json` |
| ops/families | **228 ops / 34 families** | plan 契约 |

> 上游 3.1 把这套压成 **6 工具 / 25 命令 / protocol 13 / 29 路由**，并**移除了资产/生成命令**（polyhaven / hyper3d / sketchfab / polypizza / hunyuan3d 下载类）。这些是我们「靠素材做优质作品」的生产力，**不随上游丢弃**。所以「跟新」只可能是 `选择性移植`，不可能是「升级成 3.1」。

---

## 4. 当前分诊快照（2026-12-02）

- 上游领先 **192** 个非 merge 提交（`HEAD..origin/main`，deepen 500 后）。
- 我们领先 **1** 个提交（`--python-exit-code` 加固）。
- 可移植候选 **15** 条；其中已核定为 **NOT APPLICABLE** 的典型：
  - `42cf8dc6`（`fix(view): decode the capture kernel JSON before reading the PNG`）—— 我们的 `runtime/core/output/parse.ts::extractTag` 已经 `JSON.parse`，等价能力已在。
  - `d8a58e9e`（`fix(paths-live): use ntpath for Blender-side paths off POSIX`）—— 我们树内无 `_paths_live.py`、无 `ntpath` 用法，不适用。
- 其余候选需逐条按第 2 步证据核对后再定 apply/skip（详见 `reports/2026-12-02.md`）。

---

## 5. 分诊器 `scripts/upstream-sync.mjs`

零依赖 Node ESM，只读 `git`，不启动 Adobe/Blender。

```bash
node scripts/upstream-sync.mjs [--fetch] [--json] [--upstream <ref>] [--limit N] [--out <file>]
```

| 参数 | 作用 |
|---|---|
| `--fetch` | 先 `git fetch --deepen=500 <remote>`（读 `UPSTREAM_PROXY` 环境变量走代理） |
| `--upstream <ref>` | 对比基准，默认 `origin/main` |
| `--limit N` | 最多分析 N 个提交，默认 500 |
| `--json` | 输出机器可读 JSON（而非 Markdown） |
| `--out <file>` | 写报告到文件，同时回显摘要 |

**退出码**：`0` 正常；`2` 上游 ref 不存在（需先 `--fetch` 或检查 remote）。

**报告结构**：路径直方图 → 可移植候选表（带 caveat 块）→ 全量表。报告落在 `docs/upstream-sync/reports/`，文件名用日期。
