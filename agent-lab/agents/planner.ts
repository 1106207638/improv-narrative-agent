import type { LLMClient } from '../llm/client'
import { parseLenient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { BeatPlan } from './types'

/** L1 baseline prompt —— 不提 type,保 L1 对比纯净 */
const PLANNER_SYSTEM_BASE = `你是一名玄幻修真小说的「导演」。给定一个章节段的骨架与约束,你的任务是把"这一段要写什么"拆成有序的叙事节拍(beat)。
只输出 JSON,形如:{"beats":[{"goal":"这一拍要达成什么","constraints":["硬约束1","硬约束2"]}]}。
要求:① beat 顺序即叙事顺序;② 每个 beat 的 constraints 必须把"必触发 Canon 事件""不可泄漏的秘密""NPC 口吻"落到具体条目;③ 不写正文,只写计划。`

/** L2-b Orchestrator prompt —— 要求 LLM 标注内容类型 */
const PLANNER_SYSTEM_TYPED = `你是一名玄幻修真小说的「导演」。给定一个章节段的骨架与约束,你的任务是把"这一段要写什么"拆成有序的叙事节拍(beat),并为每个 beat 标注内容类型。
只输出 JSON,形如:{"beats":[{"goal":"这一拍要达成什么","constraints":["硬约束1"],"type":"dialogue|action|description"}]}。
要求:① beat 顺序即叙事顺序;② 每个 beat 的 constraints 必须把"必触发 Canon 事件""不可泄漏的秘密""NPC 口吻"落到具体条目;③ type 三选一 —— dialogue(以人物对话为主)/ action(以动作打斗为主)/ description(以场景氛围或内心戏为主);④ 不写正文,只写计划。`

export interface PlannerOptions {
  /**
   * true = L2-b Orchestrator(要求 LLM 标 type,送入「标注内容类型」版 prompt)。
   * false / 省略 = L1 baseline(不提 type,beat.type 兜底 description,保对比纯净)。
   * 默认 false。
   */
  withTypes?: boolean
}

function buildPlannerUser(brief: ChapterBrief): string {
  const npc = brief.npcDirectives.map((n) => `- ${n.name}:${n.toneHint}`).join('\n') || '(无)'
  return [
    `【章节】Arc${brief.arc} 第${brief.chapterIndex}章《${brief.title}》`,
    `【本段主事件】${brief.mainEvent}`,
    `【段落骨架】\n${brief.skeleton}`,
    `【本章必触发 Canon 事件(必须全部覆盖)】\n${brief.arcSegmentCanonEvents.map((e) => `- ${e}`).join('\n')}`,
    `【NPC 口吻指示】\n${npc}`,
    `请输出 beat 计划 JSON。`,
  ].join('\n\n')
}

export interface Planner {
  run(brief: ChapterBrief): Promise<BeatPlan>
}

export function createPlanner(client: LLMClient, opts: PlannerOptions = {}): Planner {
  const system = opts.withTypes ? PLANNER_SYSTEM_TYPED : PLANNER_SYSTEM_BASE
  return {
    async run(brief) {
      const res = await client.chat(
        [
          { role: 'system', content: system },
          { role: 'user', content: buildPlannerUser(brief) },
        ],
        { temperature: 0.7 },
      )
      const parsed = parseLenient<{ beats?: unknown }>(res.content)
      if (!parsed || !Array.isArray(parsed.beats)) {
        throw new Error('Planner: LLM 输出缺少 beats 数组')
      }
      if (parsed.beats.length === 0) {
        throw new Error('Planner: beats 为空,规划未产出任何节拍')
      }
      const VALID_TYPES = new Set(['dialogue', 'action', 'description'])
      const beats = parsed.beats.map((b: any) => ({
        goal: String(b?.goal ?? ''),
        constraints: Array.isArray(b?.constraints) ? b.constraints.map(String) : [],
        type: VALID_TYPES.has(b?.type) ? (b.type as 'dialogue' | 'action' | 'description') : 'description',
      }))
      return { beats }
    },
  }
}
