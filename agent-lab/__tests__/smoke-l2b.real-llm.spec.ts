import { describe, it, expect } from 'vitest'
import { DeepSeekClient } from '../llm/client'
import { createL2bPipeline } from '../agents/pipeline-l2b'
import { getChapterBrief } from '../data/brief'
import { runCanonGate } from '../eval/gate'

const KEY = process.env.DEEPSEEK_API_KEY
// 无 key 默认 skip:CI/本地无密钥不挂(env-guard 模式,同 smoke.real-llm.spec.ts)
const d = KEY ? describe : describe.skip

d('L2-b pipeline 真 LLM 冒烟(需 DEEPSEEK_API_KEY)', () => {
  it('concat 档:能产出正文 + gate 不漏真名', async () => {
    const client = new DeepSeekClient({ apiKey: KEY! })
    const brief = getChapterBrief(1, 1)
    const r = await createL2bPipeline(client, { stitchMode: 'concat' }).run(brief)
    expect(r.finalDraft.length).toBeGreaterThan(50)
    expect(r.segments && r.segments.length).toBeGreaterThan(0)
    // 专家命中总数应等于 beat 数(每个 beat 恰好路由一个专家)
    expect(Object.values(r.expertHits ?? {}).reduce((a, b) => a + b, 0)).toBe(r.plan.beats.length)
    const gate = runCanonGate(r.finalDraft, brief.canonPacket)
    expect(gate.trueNameLeak).toBe(false)
  }, 120_000)

  it('editor 档:能产出缝合正文 + gate 不漏真名', async () => {
    const client = new DeepSeekClient({ apiKey: KEY! })
    const brief = getChapterBrief(1, 1)
    const r = await createL2bPipeline(client, { stitchMode: 'editor' }).run(brief)
    expect(r.finalDraft.length).toBeGreaterThan(50)
    expect(r.segments && r.segments.length).toBeGreaterThan(0)
    // 专家命中总数应等于 beat 数(两档共享 produceSegments,数量一致)
    expect(Object.values(r.expertHits ?? {}).reduce((a, b) => a + b, 0)).toBe(r.plan.beats.length)
    const gate = runCanonGate(r.finalDraft, brief.canonPacket)
    expect(gate.trueNameLeak).toBe(false)
  }, 120_000)
})
