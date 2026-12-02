/** 15 个模型工具的注册聚合（顺序与 v2.6.2 apply 内原顺序一致；每个工具自带 ctx.effect 键）。 */
import { registerSee } from './see/index.js'
import { registerDo } from './do/index.js'
import { registerWatch } from './watch/index.js'
import { registerCmd } from './cmd.js'
import { registerCommands } from './commands.js'
import { registerLoop } from './loop/index.js'
import { registerPerf } from './perf.js'
import { registerOpt } from './opt.js'
import { registerHeadless } from './headless/index.js'
import { registerPlan } from '../plan/tool.js'
import { registerWorker } from './worker/index.js'
import { registerTxn } from './txn/index.js'
import { registerPreset } from './preset/index.js'
import { registerJob } from './job/index.js'
import { registerViewport } from './viewport/index.js'
import type { HostContext } from '../host/context.js'
import { guardToolRegistration } from './name-guard.js'

export function registerTools(ctx: HostContext, port: number): void {
  // 工具名唯一性 fail-fast：本周期内重名立即抛错（护住「后者覆盖前者 / 静默少一个」）。
  // 仅作用于这次 15 工具聚合，不影响 TUI / 生命周期 / 降级占位等其它注册点。
  const g = guardToolRegistration(ctx)
  // ---------- A. AI 实时交互原语 ----------
  registerSee(g, port)
  registerDo(g, port)
  registerWatch(g, port)
  registerCmd(g, port)
  registerCommands(g, port)
  registerLoop(g, port)
  // ---------- 性能 / 重活 ----------
  registerPerf(g, port)
  registerOpt(g, port)
  registerHeadless(g, port)
  // ---------- 契约层 / 热会话 ----------
  registerPlan(g, port)
  registerWorker(g, port)
  registerTxn(g, port)
  registerPreset(g, port)
  registerJob(g, port)
  // ---------- 运维 ----------
  registerViewport(g, port)
}
