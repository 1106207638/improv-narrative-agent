import type { LLMClient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'

/**
 * 档位3「缝合」:Editor 通读各专家片段,只做过渡/文风统一/状态接续,不增删情节。
 * 关键词隔离铁律:含「编辑」,不含 专家/导演/写手/评审/修订(防 mock 撞词)。
 * 严禁引入任何具体真名。
 */
export const EDITOR_SYSTEM = `你是一名小说编辑。给定按顺序排列的多个正文片段(各由不同笔法分写),把它们缝合成连贯的一章。
要求:① 只补写片段之间的过渡、统一全篇文风与人称、接续好状态(位置/情绪/时间);② 不增删情节、不改写设定、不引入任何新的真名或秘密;③ 保留各片段的核心内容与亮点;④ 只输出缝合后的完整正文,不加解释或标题。`

function buildEditorUser(brief: ChapterBrief, segments: string[]): string {
  const numbered = segments.map((s, i) => `【片段${i + 1}】\n${s}`).join('\n\n')
  return [
    `【章节】Arc${brief.arc} 第${brief.chapterIndex}章《${brief.title}》`,
    `【确定性 Canon 事实包(缝合时必守,勿违背)】\n${brief.canonPacket}`,
    `【待缝合片段(按叙事顺序)】\n${numbered}`,
    `请输出缝合后的完整一章正文。`,
  ].join('\n\n')
}

export interface Editor {
  run(input: { brief: ChapterBrief; segments: string[] }): Promise<string>
}

export function createEditor(client: LLMClient): Editor {
  return {
    async run({ brief, segments }) {
      const res = await client.chat(
        [
          { role: 'system', content: EDITOR_SYSTEM },
          { role: 'user', content: buildEditorUser(brief, segments) },
        ],
        { temperature: 0.5 },
      )
      return res.content.trim()
    },
  }
}
