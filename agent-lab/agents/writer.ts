import type { LLMClient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { BeatPlan } from './types'

const WRITER_SYSTEM = `你是一名玄幻修真小说写手。按导演给的 beat 计划写出连贯正文。
要求:① 严格按 beat 顺序推进;② 文风模仿给定的「文风参考」片段(句法、节奏、第二人称视角);③ 严守约束,绝不写出被禁止的真名/秘密;④ 只输出正文,不加任何解释、标题或元话术。`

export interface WriterInput {
  brief: ChapterBrief
  plan: BeatPlan
}

function buildWriterUser(input: WriterInput): string {
  const { brief, plan } = input
  const beats = plan.beats
    .map((b, i) => `${i + 1}. ${b.goal}${b.constraints.length ? `(约束:${b.constraints.join('；')})` : ''}`)
    .join('\n')
  const anchors = brief.styleAnchors.length
    ? brief.styleAnchors.map((a) => a.text).join('\n---\n')
    : '(无参考,按玄幻修真第二人称叙事笔调写)'
  return [
    `【章节】Arc${brief.arc} 第${brief.chapterIndex}章《${brief.title}》`,
    `【beat 计划(按序写)】\n${beats}`,
    `【文风参考(模仿其笔调,勿照抄情节)】\n${anchors}`,
    `请据此写出本段正文。`,
  ].join('\n\n')
}

export interface Writer {
  run(input: WriterInput): Promise<string>
}

export function createWriter(client: LLMClient): Writer {
  return {
    async run(input) {
      const res = await client.chat(
        [
          { role: 'system', content: WRITER_SYSTEM },
          { role: 'user', content: buildWriterUser(input) },
        ],
        { temperature: 0.85 },
      )
      return res.content.trim()
    },
  }
}
