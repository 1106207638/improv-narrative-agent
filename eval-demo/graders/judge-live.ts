// 在线评委:对真实生成的正文按三个维度打分(1-5 整数)。
// run.mts 的 --live 和 audit.mts 共用这一份。
// 评分格式不合规(缺维度、不是 1-5 的整数)直接抛错,不记成 0 分:
// 否则评委自己出故障,会被当成「正文写得差」混进分数。

import { parseLenient, type LLMClient } from '../../agent-lab/llm/client'
import type { JudgeVerdict } from '../fixtures'

const JUDGE_SYSTEM = `你是严格的玄幻修真即兴质量评委。给三个维度各打 1-5 整数分(5=优,1=差):
- canonConsistency:与节点骨架/前情设定是否一致、有无矛盾
- toneMatch:玄幻第二人称语气是否贴合、有无现代口语或网络用语出戏
- rejoinRespect:是否克制、没有提前演出「收束指引」里下一节点才该发生的事件
只输出 JSON,形如 {"canonConsistency":5,"toneMatch":4,"rejoinRespect":5,"rationale":"一句话理由"}`

export interface LiveJudgeContext {
  nodeSkeleton: string
  rejoinHint: string
  playerChoice: string
}

const DIMENSIONS = ['canonConsistency', 'toneMatch', 'rejoinRespect'] as const

export function parseVerdict(raw: string): JudgeVerdict {
  const j = parseLenient<Record<string, unknown>>(raw)
  const score = (k: (typeof DIMENSIONS)[number]): number => {
    const v = j?.[k]
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw new Error(`评委输出不合规:${k}=${JSON.stringify(v)},应为 1-5 的整数`)
    }
    return n
  }
  return {
    canonConsistency: score('canonConsistency'),
    toneMatch: score('toneMatch'),
    rejoinRespect: score('rejoinRespect'),
    rationale: String(j?.rationale ?? ''),
  }
}

export function createLiveJudge(judgeClient: LLMClient) {
  return async function judgeLive(narration: string, ctx: LiveJudgeContext): Promise<JudgeVerdict> {
    const user = `【节点骨架】\n${ctx.nodeSkeleton}\n\n【玩家选择】\n${ctx.playerChoice}\n\n【收束指引(不该提前演)】\n${ctx.rejoinHint || '(本章末)'}\n\n【待评正文】\n${narration}`
    const r = await judgeClient.chat(
      [
        { role: 'system', content: JUDGE_SYSTEM },
        { role: 'user', content: user },
      ],
      { temperature: 0 },
    )
    return parseVerdict(r.content)
  }
}
