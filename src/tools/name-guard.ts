/**
 * 工具名唯一性护栏：把 HostContext 包一层代理，使其 tools.register 在**同一注册周期内**
 * 记住名字，重复即 fail-fast 抛错（错误里带工具名，便于定位）。
 *
 * 为什么需要：宿主自己的重复注册失败发生在注册链深处、信息笼统；而工具面「静默少一个」
 * 或「后者覆盖前者」极难察觉。这里在聚合点（registerTools）就地夹紧，作用域仅限这一次
 * 15 工具注册，不会误伤 TUI / 生命周期 / 降级占位等其它注册点。
 */
import type { HostContext } from '../host/context.js'

interface NamedTool {
  name: string
}

export function guardToolRegistration(ctx: HostContext): HostContext {
  const seen = new Set<string>()

  const toolsProxy = new Proxy(ctx.tools as object, {
    get(target, prop, receiver) {
      if (prop === 'register') {
        return (def: NamedTool): unknown => {
          const name = def && typeof def.name === 'string' ? def.name : ''
          if (name) {
            if (seen.has(name)) {
              throw new Error(
                '重复注册工具名 "' +
                  name +
                  '"：同一注册周期内该名字已被注册过（检查是否有 registrar 重复挂载或名字冲突）',
              )
            }
            seen.add(name)
          }
          const realRegister = Reflect.get(target, 'register', target) as (d: NamedTool) => unknown
          return realRegister.call(target, def)
        }
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value
    },
  })

  const ctxProxy = new Proxy(ctx as object, {
    get(target, prop, receiver) {
      if (prop === 'tools') return toolsProxy
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value
    },
  })

  return ctxProxy as unknown as HostContext
}
