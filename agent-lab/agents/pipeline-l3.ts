import type { LLMClient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { BeatPlan, Critique, ExpertRole } from './types'
import type { Pipeline, PipelineResult } from './pipeline'
import { createPlanner } from './planner'
import { createWriter } from './writer'
import { produceSegments } from './pipeline-l2b'
import { concatStitch } from './stitch'
import { createEditor } from './editor'
import { createCritic } from './critic'
import { createReviser } from './reviser'
import { assessComplexity } from './assessor'
import { decideAction } from './decider'

export interface L3PipelineOptions {
  /** simple/complex 路由阈值(Assessor),默认 18 */
  complexityThreshold?: number
  /** coherence <= 此值且有片段时触发 restitch(Decider),默认 3 */
  coherenceFloor?: number
  /** 反思循环行动硬上限,默认 3 */
  maxReflectRounds?: number
}

/**
 * L3 自适应反思 agent:确定性 Assessor 上层路由 + 确定性 Decider 下层反思循环。
 * 纯复用 L1(planner+writer)/ L2-b(produceSegments+裸拼)的生成组件,不调它们的完整 pipeline。
 */
export function createL3Pipeline(client: LLMClient, opts: L3PipelineOptions = {}): Pipeline {
  const complexityThreshold = opts.complexityThreshold ?? 18
  const coherenceFloor = opts.coherenceFloor ?? 3
  const maxReflectRounds = opts.maxReflectRounds ?? 3

  // 数值 option 校验(fail-fast):防 NaN/Infinity 让确定性逻辑静默失效。
  // 尤其 maxReflectRounds —— 反思循环是 while(true) 仅靠 `round >= maxRounds` 停,
  // 非有限值(NaN/Infinity)会令硬上限失效 → 无限反思循环烧 LLM 调用(交叉审查发现)。
  if (!Number.isInteger(maxReflectRounds) || maxReflectRounds < 0) {
    throw new Error(`createL3Pipeline: maxReflectRounds 必须是非负整数,收到 ${maxReflectRounds}`)
  }
  if (!Number.isFinite(complexityThreshold)) {
    throw new Error(`createL3Pipeline: complexityThreshold 必须是有限数,收到 ${complexityThreshold}`)
  }
  if (!Number.isFinite(coherenceFloor)) {
    throw new Error(`createL3Pipeline: coherenceFloor 必须是有限数,收到 ${coherenceFloor}`)
  }

  const planner = createPlanner(client) // L1 路径:withTypes=false baseline,保对比纯净
  const writer = createWriter(client)
  const editor = createEditor(client)
  const critic = createCritic(client)
  const reviser = createReviser(client)

  return {
    async run(brief: ChapterBrief): Promise<PipelineResult> {
      // ── 上层:确定性路由 ──
      const route: 'l1' | 'l2b' =
        assessComplexity(brief, { threshold: complexityThreshold }) === 'complex' ? 'l2b' : 'l1'

      // ── 生成初始 draft ──
      let plan: BeatPlan
      let segments: string[] | undefined
      let expertHits: Partial<Record<ExpertRole, number>> | undefined
      let draft: string
      if (route === 'l2b') {
        const prod = await produceSegments(client, brief)
        plan = prod.plan
        segments = prod.segments
        expertHits = prod.expertHits
        draft = concatStitch(segments) // 初始裸拼,接缝税交给反思循环按需修
      } else {
        plan = await planner.run(brief)
        draft = await writer.run({ brief, plan })
        segments = undefined
      }
      const hasSegments = segments !== undefined

      // ── 下层:反思循环(Critic 评 → Decider 选行动 → 执行 → 自适应停)──
      const critiques: Critique[] = []
      const actions: Array<'restitch' | 'revise'> = []
      let rounds = 0
      // 不变式:rounds = 已执行行动数;每轮先评后决;硬上限或收敛即停
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const critique = await critic.run({ brief, draft })
        critiques.push(critique)
        const action = decideAction(critique, { hasSegments, round: rounds, maxRounds: maxReflectRounds, coherenceFloor })
        if (action === 'stop') break
        actions.push(action)
        if (action === 'restitch') {
          // restitch 用原始 segments 重缝(非上轮 draft);segments 在 l2b 路径必存在
          draft = await editor.run({ brief, segments: segments! })
        } else {
          draft = await reviser.run({ brief, draft, critique })
        }
        rounds++
      }

      return { finalDraft: draft, plan, critiques, rounds, segments, expertHits, route, actions }
    },
  }
}
