# dsh-blender-plugin 设计与仓库更新方案（v2 · 事实修正版）

> 结论前置：上游 `sixtysevenlf/dsh-blender-plugin` 已做**破坏性大重构**（`v3.1.0-alpha.x`，`origin/main`=96b2e08）。我们仓库（`xyxcdg/dsh-blender-plugin`，`fix/v3.0.6-hardening`，HEAD 0732fa3，版本 3.0.6）落后一代，且与上游**无共同祖先**（merge-base 为空）。但直接照搬 3.1 会**丢掉资产/生成管线**（下游证据见第二节），对一个"要靠素材做出优质作品"的目标是净损失。
>
> **推荐动作 = 能力保全型升级（方案 A）**：以我们仓库为基线，只吸收 3.1 里"修真实病灶"的架构件（JobStore 统一 / ProcessSupervisor / 单一版本源+工具重名 fail-fast / 渲染输入收紧），**不照搬**地址导入式 Python 破坏性重写、**不丢弃**资产命令。
>
> **唯一需要老爹拍板的取舍**：资产/生成管线（PolyHaven / Hyper3D / Sketchfab / PolyPizza / Hunyuan3D）留还是不留。我默认**留**（方案 A）。

本文件 = 设计基线 + 事实对照 + 决策 + 落地切片 + 验收判据 + 回滚。所有数字标注 `[已验证]` / `[源码声明·未构建验证]`，不混同。

---

## 一、现状 vs 上游（修正后硬事实）

> 旧版本文档的"路由数"一栏是**写反的**（旧文写"我方 29 / 上游 42"）。真相相反，本表为准。

| 维度 | 我们仓库 (0732fa3 · 3.0.6) | 上游 origin/main (96b2e08 · 3.1.0-alpha.1) |
|---|---|---|
| 工具面 | **15 个** `blender_rt_*`（see/do/watch/cmd/commands/loop/perf/opt/headless/plan/worker/txn/preset/job/viewport）`[已验证]` | **6 个**（see/op/py/run/session/inspect）`[源码]` |
| addon / 协议 | addon **1.11** / protocol **11** / **38 命令**(22 base+16 gated) `[已验证]` | addon **2.1.1** / protocol **13** / **25 命令** `[源码声明]` |
| Python 模块 | 属性注入 + `ensure*`/`preloadChunk`/`injectModule`，5 域 43 模块 `[已验证]` | **地址导入** API（`K.api("<domain>.<module>")`），6 域（新增 animation）`[已验证 domains]` |
| 路由 | **42 routes**（`gen-routes OK · 42 · sha256 828e45a5b441`）`[已验证]` | 源码称 **29 routes** `[源码声明·未构建验证]` |
| 节点 | node **v24.19.0** `[已验证]` | `engines.node >=24.9` `[源码]` |
| 构建/测试 | build ✓ / typecheck ✓ / unit **718 pass**(82 文件,1 expected-fail,2 skip) `[已验证]` | 需 `npm install` 后才能基线（worktree 310 依赖未装）`[未验证]` |
| 历史 | 与上游无共同祖先 `[已验证]` | 单根重写 |

**我们仓库已实装且全绿的基线（改任何东西之前的状态）**：`npm run build` exit 0；`npm run typecheck` exit 0；`npm run test:unit` 718 通过。任何升级的验收起点就是"不低于这个绿"。

---

## 二、能力回归分析（本次新发现，决定方案的关键）

`[已验证]` 我们 addon 1.11 的 **38 命令含完整资产/生成管线**：
- polyhaven：`get_polyhaven_categories / search_polyhaven_assets / download_polyhaven_asset / get_polyhaven_status`
- hyper3d：`create_hyper3d_job / poll_hyper3d_job_status / import_generated_asset_hyper3d / get_hyper3d_status`
- sketchfab：`search_sketchfab_models / get_sketchfab_model_preview / download_sketchfab_model`
- polypizza：`search_polypizza_models / download_polypizza_model`
- hunyuan3d：`create_hunyuan_job / poll_hunyuan_job_status / import_generated_asset_hunyuan`
- 另有：`export_scene`、`execute_code`、`describe_node_type`、`bpy_api_lookup`、`drain_human_activity`、`get/set_telemetry_consent`、选区/集合回传桥。

`[源码声明]` 上游 3.1 的 `MIGRATIONS.md` 明确**移除以下 13 个 addon 命令、且无别名**：
`export_scene, set_texture, download_polyhaven_asset, create_rodin_job, download_sketchfab_model, download_polypizza_model, create_hunyuan_job, get_telemetry_consent, set_telemetry_consent, drain_human_activity, get_polyhaven_asset_preview`（及其余生成类）。

> 👉 **判据结论**：3.1 的协议 13 把"直接从 PolyHaven/Sketchfab/生成模型拉素材"这条链路从 addon 层拿掉了。它可能在新 `native/` 或 `tools/` 层以别的形态重做，**但源码里没有等价命令别名**，且 worktree 310 尚未安装依赖、未构建，无法验证新链路是否真的补回这些能力。对目标"完完全全掌控 Blender + 优质作品"，**资产管线是可量化的生产力（尤其做有素材的成品），盲从 3.1 是净损失**。

因此：**先按能力保全（A）推进；严格跟上游（B）作为备选，仅在确认 3.1 新链路能等价补回资产能力后再切。**

---

## 三、上游 3.1 里"该拿的真东西" vs "不该照搬的破坏"

### 该拿（真实病灶的修复，与我们旧痛点一一对应）
1. **JobStore 统一 + 状态机 `job-<uuid>`** → 治我们"幽灵 running 台账"（run-mx46y7124npq 这类 stuck 状态永不收口）。
2. **ProcessSupervisor（App 级）** → 治孤儿进程占端口 / 静默回退到 builtin。
3. **Vision 单实例 + 准入（超限返回 `vision_busy`）** → 治并发出图打架。
4. **`createEngine(options, deps)` 依赖注入** → 删可变的 `E` 全局袋，可测性上升。
5. **渲染输入收紧**（alpha.2）：`output` 只接受绝对路径或 `//` 前缀；`engine` 白名单校验（非法 → `invalid_params`）；EEVEE 别名按版本映射。→ 治"要 EEVEE_NEXT 结果静默渲成 Workbench"的假成功，这是"作品画质莫名不对"的隐性杀手，**强烈该拿**。
6. **单一版本源 + doctor 版本不一致可见**；工具重名注册 fail-fast。→ 这两个是我们旧审计里点出的静默点，成本低、收益高。

### 不该照搬（破坏性 / 净损失）
1. **Python 地址导入式重写**：删 `ensure*`/`preloadChunk`/`injectModule` 全体、模块树搬家、配置改地址预加载值。→ 这是**全仓级破坏**，改动风险与回归面巨大，且与"先设计好、稳"矛盾。可选做，但**不放进首批切片**。
2. **丢弃资产/生成命令**（见第二节）。→ 与"优质作品"目标相反。
3. **6 工具大收敛**：15→6 减少工具面注入（省 token 是好事），但会把 `rt_*` 历史用法全改名，**用户既有调用/技能要跟着改**；收益是省注入，代价是迁移成本 + 生态断点。列为后续可选，不进首批。

---

## 四、决策

### 方案 A（推荐，默认执行）：能力保全型升级
- 基线 = 我们仓库 0732fa3（已全绿）。
- 吸收：JobStore 统一、ProcessSupervisor、渲染输入收紧、单一版本源+重名 fail-fast、Provider 清理（去掉 dead premium/tripo 通道）。
- 不吸收（至少首批）：地址导入重写、6 工具收敛、丢弃资产命令。
- 结果：既修真实病灶，又**资产管线与既有工具面全部保留**，风险可控、可回滚。

### 方案 B（备选）：严格跟上游 3.1
- 以 origin/main 为新基线，丢弃我们 2 个冗余提交（0732fa3 `--python-exit-code` 已被上游 legacy render 路径覆盖；59f68b4 本就是 `sixtysevenlf` 上游血缘）。
- 代价：资产管线待新链路验证或重实现；addon 需升 2.1.1/protocol 13 并重启 Blender；6 工具改名，需同步改用户既有调用/技能。
- 仅在确认 3.1 新链路等价补回资产能力后启用。

> 两个"我们的提交可丢"的判断不变，且有据：`0732fa3` 的 `--python-exit-code 1` 上游 legacy 渲染路径以 `--python-exit-code 2` 独立实现；`59f68b4` 作者即上游维护者。

---

## 五、落地切片（方案 A，有序、每片可回滚、每片有 DoD）

> 纪律：一片一提交、一片一类型检查+单测、contract 计数变更同步写文档；lib/ 产物用 build 重新生成，不手改。

- **阶段 0 · 固化基线（已完成）**：build ✓ / typecheck ✓ / unit 718 ✓ 已记录为验收起点。
- **阶段 1 · 渲染输入收紧（最高性价比，先做）**：`engine` 白名单 + EEVEE 版本映射；`output` 只收绝对/`//` 前缀，否则 `render_output_invalid`；非法 `engine` → `invalid_params`。DoD：新增 3 条失败用例先行 + 3 条通过；旧无头渲染用例不回归。**这条直接治"画质莫名不对"。**
- **阶段 2 · 单一版本源 + 工具重名 fail-fast**：`src/tools/index.ts` 注册前查重名，重复即抛；版本从 package.json 单一读取，doctor 不一致告警。DoD：重名注册单测（应抛）+ doctor 版本一致性单测。
- **阶段 3 · JobStore 台账收口**：把长活状态机统一，`running` 必须有真实子进程 + 心跳；进程消失即判失败并收口（治幽灵 running）。DoD：模拟"子进程被杀"用例，断言状态从 running→failed 而非永久 running。
- **阶段 4 · ProcessSupervisor 孤儿回收**：listen 前回收占端口的孤儿；探活失败不静默回退 builtin。DoD：预置假孤儿占端口，断言启动前被回收 + 明确报错不静默。
- **阶段 5 · 资产管线保活验证**：对 polyhaven/sketchfab/hunyuan 各跑一次真实 status/搜索命令（有网/有 key 的走真，没有的走 stub 断言 wire 命令在册且可路由）。DoD：`get_*_status` 与 `search_*` 返回结构正确；命令数仍 38。

> 每片完成后：`npm run build && npm run typecheck && npm run test:unit` 必须全绿且用例数只增不减；commit trailer `AI-Assisted: 洄 (dsh)`。

---

## 六、验收判据 & 回滚

**总验收（"装上了不等于可用"）**：
1. build/typecheck/unit 三绿，且 unit 通过数 ≥ 718。
2. addon 命令数仍 38、协议仍 11（方案 A 不动 addon 协议）；路由 42 不变或按 config 重新生成并回读 sha。
3. 端到端：GUI Blender 起 addon → `get_addon_info` 回 `[1,11]/11` → 一次真实无头渲染出图且 **engine 与请求一致**（回读渲染日志的 engine 行，不信退回码）。
4. 资产命令：至少 `get_polyhaven_status` 真返回（有网）或 stub 结构正确（无网），证明管线未断。

**回滚**：每片一 commit，回滚 = `git revert <sha>` 或回到 `0732fa3` 基线；tag 一个 `v3.0.6-pre-upgrade` 作安全点。addon 不动 → 无需重装 Blender 扩展。

---

## 七、上游联动与「跟新」机制（2026-12-02 增补）

> 本节回答老爹最新指令「插件要和上游保持联动跟新」。落地文档见 `docs/upstream-sync/README.md`，分诊器见 `scripts/upstream-sync.mjs`，快照报告见 `docs/upstream-sync/reports/2026-12-02.md`。

### 7.1 为什么只能「选择性移植」，不能 merge
`[已验证]` 两仓库 **merge-base 为空**（无共同祖先），且本仓库是**浅克隆**（存在 `.git/shallow`）。所以「跟新」在物理上不可能是 `git merge/rebase`——那会把整棵 3.1 树拖进来，直接与我们的 38 命令/资产管线冲突。**唯一正确形态 = 持续 `git fetch` 监控 + 逐条择取修补（diff transplant + 适配）。**

> 浅克隆的更正说法：默认历史被截断，未 deepen 前 `HEAD..origin/main` 会**少算**提交；做完整分诊必须先 `--deepen=500`。分诊器 `--fetch` 已内置。

### 7.2 当前分诊快照（2026-12-02）
- 上游领先 **192** 个非 merge 提交；我们领先 **1**（`--python-exit-code` 加固）。
- 可移植候选 **15** 条。已核定 **NOT APPLICABLE** 2 条，附证据：
  - `42cf8dc6 [runtime] fix(view): decode the capture kernel JSON before reading the PNG` → 我们的 `runtime/core/output/parse.ts::extractTag` 第 5–11 行已 `JSON.parse(m[1])`，`runtime/core/engine-api/view.ts` 拿到的是已解码对象，**等价能力已在**，无需移植。
  - `d8a58e9e [py] fix(paths-live): use ntpath for Blender-side paths off POSIX` → 我们树内**无** `_paths_live.py`、**无** `ntpath` 用法，架构不存在该缺陷面，**不适用**。
- 其余 13 条（Gateway 路由、channelbag fcurve、vision 准入槽、EEVEE 版本标识、qc dispatch、input-bar 提示等）需逐条按「文件/函数是否存在 + 是否已有等价实现」证据核对后再定 apply/skip。**其中 `37906ff5`/`c6f7314d`（EEVEE 标识）我们 `rig.py::_set_engine` 已做 EEVEE↔_NEXT 版本安全映射，先按疑似 NOT APPLICABLE 处理，核对后归档。**

### 7.3 联动不越过能力红线
任何一次联动都必须保住：**15 工具 / 38 命令 / protocol 11 / 42 路由 / 228 ops**。上游 3.1 的 6 工具/25 命令/协议 13/29 路由，以及它对资产/生成命令的移除，**不随上游接受**——资产管线是「做优质作品」的生产力，是方案 A 的核心保留项（见第二节）。

---

## 八、旧文档错误修正清单（本 v2 已改）
1. **路由数写反**：旧文"我方 29 / 上游 42" → 真值"我方 **42**(已验证) / 上游 **29**(源码声明未验证)"。
2. **Python 模块数**：旧文"37 个 ensure*" → 我方 5 域 43 模块(已验证)；上游 6 域含 animation(已验证)。
3. **ops/families "34/228"**：该数是"回滚到 v2.6.2"的口径，不等于 3.0.6 现役，标注为非权威、需按现役 addon 重数（现役=38 命令）。
4. **补入能力回归分析**（第二节）——旧文完全没有，是最关键的一节。
5. **补入"该拿 vs 不该照搬"决策表**（第三节）与方案 A/B（第四节）。
