import { describe, it, expect } from 'vitest'
import { routeBeat } from '../router'
import type { BeatType } from '../types'

describe('routeBeat', () => {
  it('三种 beat 类型各路由到同名专家角色', () => {
    expect(routeBeat('dialogue')).toBe('dialogue')
    expect(routeBeat('action')).toBe('action')
    expect(routeBeat('description')).toBe('description')
  })

  it('未知类型(防御)兜底 description', () => {
    // 运行期 LLM 可能漏标;类型上用 as 绕过,验证运行期不抛、落到通用专家
    expect(routeBeat('weird' as BeatType)).toBe('description')
  })
})
