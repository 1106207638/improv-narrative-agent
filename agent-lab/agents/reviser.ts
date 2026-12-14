import type { LLMClient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { Critique } from './types'

const REVISER_SYSTEM = `你是一名玄幻修真小说修订者。给定原正文与评审的问题清单,逐条针对性修订,保留原文优点。
要求:① 只针对 issues 改,不无关重写;② 仍严守 Canon(不泄漏未到时机的真名/秘密);③ 只输出修订后的完整正文,不加解释。`

export interface ReviserInput {
  brief: ChapterBrief
  draft: string
  critique: Critique
}

function buildReviserUser(input: ReviserInput): string {
  const { brief, draft, critique } = input
  return [
    `【确定性 Canon 事实包(修订时必守)】\n${brief.canonPacket}`,
    `【原正文】\n${draft}`,
    `【评审指出的问题(逐条改)】\n${critique.issues.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    `请输出修订后的完整正文。`,
  ].join('\n\n')
}

export interface Reviser {
  run(input: ReviserInput): Promise<string>
}

export function createReviser(client: LLMClient): Reviser {
  return {
    async run(input) {
      const res = await client.chat(
        [
          { role: 'system', content: REVISER_SYSTEM },
          { role: 'user', content: buildReviserUser(input) },
        ],
        { temperature: 0.7 },
      )
      return res.content.trim()
    },
  }
}
