import { describe, it, expect } from 'vitest'
import { DeepSeekClient, MODEL_JUDGE } from '../llm/client'
import { getChapterBrief } from '../data/brief'
import { createPipeline } from '../agents/pipeline'
import { createJudge } from '../eval/judge'
import { runCanonGate } from '../eval/gate'

const KEY = process.env.DEEPSEEK_API_KEY
// 无 key 默认 skip:CI/本地无密钥不挂(真 LLM 冒烟的 env guard)
const d = KEY ? describe : describe.skip

d('真 LLM 冒烟(需 DEEPSEEK_API_KEY)', () => {
  it('Arc1 c1 跑通 pipeline→judge→gate,出分且 gate 不泄真名', async () => {
    const generationClient = new DeepSeekClient({ apiKey: KEY! })
    const judgeClient = new DeepSeekClient({ apiKey: KEY!, model: MODEL_JUDGE })
    const brief = getChapterBrief(1, 1)
    const result = await createPipeline(generationClient).run(brief)
    expect(result.finalDraft.length).toBeGreaterThan(50)

    const judge = await createJudge(judgeClient).run({ brief, finalDraft: result.finalDraft })
    expect(judge.average).toBeGreaterThanOrEqual(1)
    expect(judge.average).toBeLessThanOrEqual(5)

    const gate = runCanonGate(result.finalDraft, brief.canonPacket)
    // c1 真名解禁前 —— 真链路下不应泄漏主角真名(若泄漏说明 prompt 约束/数据有问题)
    expect(gate.trueNameLeak).toBe(false)
  }, 120_000)
})
