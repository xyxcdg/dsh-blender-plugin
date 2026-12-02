import { describe, expect, it } from 'vitest'
import { guardToolRegistration } from '../../../src/tools/name-guard.js'
import type { HostContext } from '../../../src/host/context.js'

// 工具名唯一性 fail-fast：registerTools 的聚合点必须在同一注册周期内拦截重名，
// 避免「后注册者覆盖前者 / 工具面静默少一个」这类难查问题（宿主自己的重复注册失败
// 延迟且笼统，且发生在注册链深处，信息不足以定位到具体工具）。

interface Recorder {
  ctx: HostContext
  names: string[]
}

function makeCtx(): Recorder {
  const names: string[] = []
  const ctx = {
    tools: {
      register(def: { name: string }): { name: string } {
        names.push(def.name)
        return def
      },
    },
    effect(fn: () => unknown): () => void {
      fn()
      return () => {}
    },
  } as unknown as HostContext
  return { ctx, names }
}

describe('guardToolRegistration 工具名唯一性', () => {
  it('不同名工具正常放行，底层真的收到注册', () => {
    const { ctx, names } = makeCtx()
    const g = guardToolRegistration(ctx)
    g.tools.register({ name: 'a' } as never)
    g.tools.register({ name: 'b' } as never)
    expect(names).toEqual(['a', 'b'])
  })

  it('同名第二次注册抛错，且错误里带工具名', () => {
    const { ctx } = makeCtx()
    const g = guardToolRegistration(ctx)
    g.tools.register({ name: 'blender_rt_cmd' } as never)
    expect(() => g.tools.register({ name: 'blender_rt_cmd' } as never)).toThrow(
      /重复注册工具名 "blender_rt_cmd"/,
    )
  })

  it('effect 内注册同样被拦截（registrar 就是在 effect 里注册的）', () => {
    const { ctx } = makeCtx()
    const g = guardToolRegistration(ctx)
    g.effect(() => g.tools.register({ name: 'x' } as never))
    expect(() => g.effect(() => g.tools.register({ name: 'x' } as never))).toThrow(
      /重复注册工具名 "x"/,
    )
  })

  it('不修改真实 ctx：绕过 guard 直接注册同名不报错（guard 只是代理层）', () => {
    const { ctx, names } = makeCtx()
    const g = guardToolRegistration(ctx)
    g.tools.register({ name: 'z' } as never)
    // 直接走真实 ctx 再注册同名：应成功，证明真实对象未被改写
    ctx.tools.register({ name: 'z' } as never)
    expect(names).toEqual(['z', 'z'])
  })
})
