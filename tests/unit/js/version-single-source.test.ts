import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// PLUGIN_VERSION 只能有一个真源：package.json 的 version。
// src/version.generated.ts 由 scripts/gen-version.mjs 生成，constants.ts 再转发它。
// 本测试钉住「三处恒等」，防止有人再手改其中一处造成版本漂移。

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..', '..')

function readJson(rel: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) as Record<string, unknown>
}

describe('PLUGIN_VERSION 单一真源', () => {
  it('version.generated.ts 与 package.json.version 恒等', async () => {
    const pkg = readJson('package.json')
    const { PLUGIN_VERSION } = await import('../../../src/version.generated.js')
    expect(PLUGIN_VERSION).toBe(String(pkg.version))
  })

  it('constants.ts 转发的 PLUGIN_VERSION 与 version.generated.ts 恒等', async () => {
    const { PLUGIN_VERSION: fromConstants } = await import('../../../src/constants.js')
    const { PLUGIN_VERSION: fromGenerated } = await import('../../../src/version.generated.js')
    expect(fromConstants).toBe(fromGenerated)
  })

  it('生成文件带 AUTO-GENERATED 头（check-structure 靠它跳过函数预算）', () => {
    const src = readFileSync(path.join(ROOT, 'src/version.generated.ts'), 'utf8')
    expect(src.split('\n')[0]).toContain('AUTO-GENERATED FILE')
    expect(src).toContain('Source: package.json')
    expect(src).toContain('source-sha256:')
  })
})
