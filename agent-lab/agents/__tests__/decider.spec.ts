import { describe, it, expect } from 'vitest'
import { decideAction, type ReflectContext } from '../decider'
import type { Critique } from '../types'

/** 造 critique;coherence 单独可调,其余维度填 4(不影响决策) */
function critique(pass: boolean, coherence: number): Critique {
  return {
    pass,
    issues: pass ? [] : ['有问题'],
    dimensions: { coherence, styleFit: 4, canonCompliance: 5, engagement: 4 },
  }
}

/** 默认 ctx:有片段、第 0 轮、上限 3、coherence 地板 3 */
function ctx(over: Partial<ReflectContext> = {}): ReflectContext {
  return { hasSegments: true, round: 0, maxRounds: 3, coherenceFloor: 3, ...over }
}

describe('decideAction', () => {
  it('pass=true → stop(各维达标,优先级最高)', () => {
    // 即便 coherence 低、有片段,pass 一律先停
    expect(decideAction(critique(true, 1), ctx())).toBe('stop')
  })

  it('round 达硬上限 → stop(即便 pass=false 且 coherence 低)', () => {
    expect(decideAction(critique(false, 1), ctx({ round: 3, maxRounds: 3 }))).toBe('stop')
  })

  it('coherence <= floor 且 hasSegments → restitch(连贯差且有片段可重缝)', () => {
    expect(decideAction(critique(false, 2), ctx())).toBe('restitch')
    expect(decideAction(critique(false, 3), ctx())).toBe('restitch') // <= 边界(3<=3)
  })

  it('coherence > floor → revise(连贯尚可,定向改而非重缝)', () => {
    expect(decideAction(critique(false, 5), ctx())).toBe('revise')
    expect(decideAction(critique(false, 4), ctx())).toBe('revise')
  })

  it('L1 路径(hasSegments=false)永不 restitch,即便 coherence 低也走 revise', () => {
    expect(decideAction(critique(false, 1), ctx({ hasSegments: false }))).toBe('revise')
  })

  it('优先级:pass 先于硬上限先于 restitch', () => {
    // round 已达上限 + coherence 低 + hasSegments,但 pass=true → 仍 stop
    expect(decideAction(critique(true, 1), ctx({ round: 3 }))).toBe('stop')
    // 硬上限先于 restitch:round 达上限 + coherence 低 + hasSegments → stop(不 restitch)
    expect(decideAction(critique(false, 1), ctx({ round: 3 }))).toBe('stop')
  })
})
