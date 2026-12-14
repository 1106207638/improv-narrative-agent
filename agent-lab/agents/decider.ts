import type { Critique } from './types'

export type ReflectAction = 'stop' | 'restitch' | 'revise'

export interface ReflectContext {
  /** 当前 draft 是否有分写片段(complex 路径才有;L1 路径 false → 永不 restitch) */
  hasSegments: boolean
  /** 已执行的反思行动数(0 = 尚未执行过任何行动) */
  round: number
  /** 反思行动硬上限 */
  maxRounds: number
  /** coherence <= 此值且 hasSegments 时触发 restitch(由 pipeline 传入,默认 3) */
  coherenceFloor: number
}

/**
 * 确定性行动决策(纯函数,可穷举单测)。顺序判定:
 * 1. critique.pass → 'stop'(各维达标)
 * 2. round >= maxRounds → 'stop'(硬上限兜底,即便未达标)
 * 3. coherence <= coherenceFloor 且 hasSegments → 'restitch'(连贯差且有片段可重缝)
 * 4. 否则 → 'revise'(定向改段)
 *
 * 说明:ReflectContext 除 { hasSegments, round, maxRounds } 外还带 coherenceFloor;
 * 它是 pipeline 的配置项,由 pipeline 传入 ctx,使阈值可配、Decider 保持无状态。
 */
export function decideAction(critique: Critique, ctx: ReflectContext): ReflectAction {
  if (critique.pass) return 'stop'
  if (ctx.round >= ctx.maxRounds) return 'stop'
  if (critique.dimensions.coherence <= ctx.coherenceFloor && ctx.hasSegments) return 'restitch'
  return 'revise'
}
