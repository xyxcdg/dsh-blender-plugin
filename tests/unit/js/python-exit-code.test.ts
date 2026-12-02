import fs from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { pkgPath } from '../../helpers/pkg'

// 回归：「假成功」修复 —— Blender 的 --python 默认不把脚本异常反映到退出码，
// 所以三条 spawn 路径（headless / job / worker）都必须显式传 --python-exit-code 1，
// 否则脚本抛异常时 Blender 仍 exit 0，插件把 status=done + ok:true 报给用户（真实踩坑）。
// 这里对两个可 import 的构造器做行为断言（换成不带该 flag 的实现即失败），
// 对未导出的 worker argv 构造器做源码级断言（与 headless-hard-exit.test.ts 同风格）。

vi.mock('../../../runtime/staging.js', () => ({
  writeHeadlessScript: () => ({
    win: 'C:\\tmp\\dsh_pycode_probe.py',
    wsl: '/tmp/dsh_pycode_probe.py',
    staging: null,
  }),
}))

import { buildHeadlessScript } from '../../../runtime/execution/headless/script.js'
import { prepareJobArgs } from '../../../runtime/execution/jobs/script/args.js'

function preparedHeadless(): Parameters<typeof buildHeadlessScript>[0] {
  return {
    opts: {},
    outdirArg: null,
    outdirWsl: null,
    outdirWin: 'C:\\tmp',
    scriptFileInfo: null,
    fileOpt: undefined,
    fileLooksPython: false,
    inputFileInfo: null,
    script: 'print("hi")',
    mods: [],
    shotsSpec: null,
    shotsWanted: false,
    engineMode: 'eevee',
    gpuOff: true,
    gpuManual: false,
    runId: 'run-test',
    envPairs: {},
    envOpt: null,
    exp: null,
    pre: '',
    gpuPre: '',
    timeoutMs: 1000,
  } as unknown as Parameters<typeof buildHeadlessScript>[0]
}

describe('--python-exit-code 1（假成功修复）', () => {
  it('buildHeadlessScript 的 argv 在 --python 之前显式带 --python-exit-code 1', () => {
    const { args } = buildHeadlessScript(preparedHeadless())
    const i = args.indexOf('--python-exit-code')
    expect(i, `args 缺 --python-exit-code: ${JSON.stringify(args)}`).toBeGreaterThanOrEqual(0)
    expect(args[i + 1]).toBe('1')
    const py = args.indexOf('--python')
    expect(py).toBeGreaterThan(i) // 顺序：--python-exit-code 1 必须在 --python 之前
  })

  it('prepareJobArgs 的基础 argv 带 --python-exit-code 1', () => {
    const E = {
      HERE: 'C:\\tmp',
      SESSION_NAME: 't',
      dumpResult: () => ({ path: null, bytes: 0 }),
      preloadChunk: (n: string) => '# ' + n,
      readScriptPath: (p: unknown) => ({ win: String(p), wsl: String(p) }),
    } as unknown as Parameters<typeof prepareJobArgs>[0]
    const { args } = prepareJobArgs(E, {})
    const i = args.indexOf('--python-exit-code')
    expect(i, `args 缺 --python-exit-code: ${JSON.stringify(args)}`).toBeGreaterThanOrEqual(0)
    expect(args[i + 1]).toBe('1')
  })

  it('worker-start 的 buildWorkerArgs 源码里带 --python-exit-code 1', () => {
    const src = fs.readFileSync(
      pkgPath('runtime', 'execution', 'workers', 'worker-start.ts'),
      'utf8',
    )
    // 源码里必须同时出现 flag 与值（允许 prettier 换行成两行），且在 --python 之前
    const flagAt = src.indexOf("'--python-exit-code'")
    const valAt = src.indexOf("'1',", flagAt)
    const pyAt = src.indexOf("'--python'")
    expect(flagAt, 'worker-start.ts 缺 --python-exit-code').toBeGreaterThanOrEqual(0)
    expect(valAt, 'worker-start.ts 的 --python-exit-code 后缺 1').toBeGreaterThan(flagAt)
    expect(pyAt).toBeGreaterThan(flagAt)
    expect(valAt).toBeLessThan(pyAt)
  })
})
