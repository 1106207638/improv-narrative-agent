import type { LLMClient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { Critique, ExpertRole, BeatPlan } from './types'
import type { Pipeline, PipelineResult } from './pipeline'
import { createPlanner } from './planner'
import { createExpert, type Expert } from './experts'
import { routeBeat } from './router'
import { concatStitch } from './stitch'
import { createEditor } from './editor'
import { createCritic } from './critic'
import { createReviser } from './reviser'

export interface L2bPipelineOptions {
  maxReviseRounds?: number
  /** 缝合档位:concat=裸拼(L2-b.0)/ editor=缝合 agent(L2-b.1) */
  stitchMode?: 'concat' | 'editor'
}

export interface SegmentProduction {
  plan: BeatPlan
  segments: string[]
  expertHits: Partial<Record<ExpertRole, number>>
}

/**
 * 产 plan + 各专家分写片段(planner Orchestrator + 逐 beat 路由产段)。
 * 抽出以便「真受控对照」复用同一份 segments —— concat 和 editor 两档共享相同的 plan/segments,
 * 唯一变量是缝合方式,避免两次独立 run 引入采样噪声。
 */
export async function produceSegments(client: LLMClient, brief: ChapterBrief): Promise<SegmentProduction> {
  const orchestrator = createPlanner(client, { withTypes: true })
  const experts: Record<ExpertRole, Expert> = {
    dialogue: createExpert(client, 'dialogue'),
    action: createExpert(client, 'action'),
    description: createExpert(client, 'description'),
  }
  const plan = await orchestrator.run(brief)
  const segments: string[] = []
  const expertHits: Partial<Record<ExpertRole, number>> = {}
  const priorGoals: string[] = []
  for (const beat of plan.beats) {
    const role = routeBeat(beat.type)
    const priorContext = priorGoals.join('；')
    const seg = await experts[role].run({ brief, beat, priorContext })
    segments.push(seg)
    expertHits[role] = (expertHits[role] ?? 0) + 1
    priorGoals.push(beat.goal)
  }
  return { plan, segments, expertHits }
}

export function createL2bPipeline(client: LLMClient, opts: L2bPipelineOptions = {}): Pipeline {
  const maxReviseRounds = opts.maxReviseRounds ?? 2
  const stitchMode = opts.stitchMode ?? 'concat'
  const editor = createEditor(client)
  const critic = createCritic(client)
  const reviser = createReviser(client)

  return {
    async run(brief: ChapterBrief): Promise<PipelineResult> {
      const { plan, segments, expertHits } = await produceSegments(client, brief)

      // 缝合
      let draft =
        stitchMode === 'editor' ? await editor.run({ brief, segments }) : concatStitch(segments)

      // Critic ⇄ Reviser(沿用 L1 逻辑)
      const critiques: Critique[] = []
      let critique = await critic.run({ brief, draft })
      critiques.push(critique)
      let rounds = 0
      while (!critique.pass && rounds < maxReviseRounds) {
        draft = await reviser.run({ brief, draft, critique })
        rounds++
        critique = await critic.run({ brief, draft })
        critiques.push(critique)
      }

      return { finalDraft: draft, plan, critiques, rounds, segments, expertHits }
    },
  }
}
