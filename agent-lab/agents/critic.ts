import type { LLMClient } from '../llm/client'
import { parseLenient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { Critique, CritiqueDimensions } from './types'

const CRITIC_SYSTEM = `你是一名严格的玄幻修真小说评审。对照 Canon 事实包与必触发事件,挑出正文的问题,并给 4 个维度打分(1-5 整数)。
维度:coherence(连贯)、styleFit(文风贴合)、canonCompliance(canon 合规:有无穿帮/泄漏未到时机的秘密)、engagement(吸引力)。
只输出 JSON:{"pass":bool,"issues":["问题1"],"dimensions":{"coherence":n,"styleFit":n,"canonCompliance":n,"engagement":n}}。
pass = 是否已达到可定稿水平(无明显问题)。`

function buildCriticUser(brief: ChapterBrief, draft: string): string {
  return [
    `【确定性 Canon 事实包】\n${brief.canonPacket}`,
    `【本章必触发 Canon 事件(应全部体现)】\n${brief.arcSegmentCanonEvents.map((e) => `- ${e}`).join('\n')}`,
    `【待审正文】\n${draft}`,
    `请输出 critique JSON。`,
  ].join('\n\n')
}

function clamp(n: unknown): number {
  const v = Math.round(Number(n))
  if (!Number.isFinite(v)) return 1
  return Math.min(5, Math.max(1, v))
}

export interface Critic {
  run(input: { brief: ChapterBrief; draft: string }): Promise<Critique>
}

export function createCritic(client: LLMClient): Critic {
  return {
    async run({ brief, draft }) {
      const res = await client.chat(
        [
          { role: 'system', content: CRITIC_SYSTEM },
          { role: 'user', content: buildCriticUser(brief, draft) },
        ],
        { temperature: 0.3 },
      )
      const parsed = parseLenient<{ pass?: unknown; issues?: unknown; dimensions?: any }>(res.content)
      if (!parsed || parsed.dimensions == null || typeof parsed.dimensions !== 'object') {
        throw new Error('Critic: LLM 输出缺少 dimensions 维度自评')
      }
      const d = parsed.dimensions
      const dimensions: CritiqueDimensions = {
        coherence: clamp(d.coherence),
        styleFit: clamp(d.styleFit),
        canonCompliance: clamp(d.canonCompliance),
        engagement: clamp(d.engagement),
      }
      return {
        pass: parsed.pass === true,
        issues: Array.isArray(parsed.issues) ? parsed.issues.map(String) : [],
        dimensions,
      }
    },
  }
}
