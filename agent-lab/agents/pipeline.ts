import type { LLMClient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { BeatPlan, Critique, ExpertRole } from './types'
import { createPlanner } from './planner'
import { createWriter } from './writer'
import { createCritic } from './critic'
import { createReviser } from './reviser'

export interface PipelineResult {
  finalDraft: string
  plan: BeatPlan
  /** 每轮 critique(初评 + 每次复评) */
  critiques: Critique[]
  /** 实际执行的 revise 轮数(0 = 首评即通过) */
  rounds: number
  /** L2-b only:各专家分写的原始片段(L1 不填) */
  segments?: string[]
  /** L2-b only:各专家命中次数(L1 不填) */
  expertHits?: Partial<Record<ExpertRole, number>>
  /** L3 only:meta 路由选的生成路径(L1/L2-b pipeline 不填) */
  route?: 'l1' | 'l2b'
  /** L3 only:反思循环各轮行动(L1/L2-b 不填) */
  actions?: Array<'restitch' | 'revise'>
}

export interface PipelineOptions {
  maxReviseRounds?: number
}

export interface Pipeline {
  run(brief: ChapterBrief): Promise<PipelineResult>
}

export function createPipeline(client: LLMClient, opts: PipelineOptions = {}): Pipeline {
  const maxReviseRounds = opts.maxReviseRounds ?? 2
  const planner = createPlanner(client)
  const writer = createWriter(client)
  const critic = createCritic(client)
  const reviser = createReviser(client)

  return {
    async run(brief) {
      const plan = await planner.run(brief)
      let draft = await writer.run({ brief, plan })
      const critiques: Critique[] = []

      // 初评
      let critique = await critic.run({ brief, draft })
      critiques.push(critique)

      let rounds = 0
      while (!critique.pass && rounds < maxReviseRounds) {
        draft = await reviser.run({ brief, draft, critique })
        rounds++
        critique = await critic.run({ brief, draft })
        critiques.push(critique)
      }

      return { finalDraft: draft, plan, critiques, rounds }
    },
  }
}
