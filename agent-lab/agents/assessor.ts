import type { ChapterBrief } from '../data/brief'

export type Complexity = 'simple' | 'complex'

export interface AssessOptions {
  /**
   * simple/complex 分界:score >= threshold 为 complex。默认 18
   * (按下方公式扫描全书的结果:c34=27/c28=19 complex;c1/c2/c3 simple)。
   */
  threshold?: number
}

/**
 * 确定性复杂度评估(纯函数,零 LLM)。
 * score = npcDirectives.length * 2 + arcSegmentCanonEvents.length
 * (多角色权重高,逼出编排价值)。score >= threshold → complex。
 */
export function assessComplexity(brief: ChapterBrief, opts: AssessOptions = {}): Complexity {
  const threshold = opts.threshold ?? 18
  const score = brief.npcDirectives.length * 2 + brief.arcSegmentCanonEvents.length
  return score >= threshold ? 'complex' : 'simple'
}
