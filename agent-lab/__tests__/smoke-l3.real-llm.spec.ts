import { describe, it, expect } from 'vitest'
import { DeepSeekClient } from '../llm/client'
import { createL3Pipeline } from '../agents/pipeline-l3'
import { getChapterBrief } from '../data/brief'
import { runCanonGate } from '../eval/gate'

const KEY = process.env.DEEPSEEK_API_KEY
// 无 key 默认 skip:CI/本地无密钥不挂(env-guard 模式,对齐 smoke-l2b.real-llm.spec.ts)
const d = KEY ? describe : describe.skip

// 本仓库只带第一卷,各章复杂度都低于默认阈值 18。冒烟测试把阈值降到 8:
// c1(score 7)走 L1,c3(NPC 最多)走 L2-b,两条路由都能覆盖到。
const COMPLEX_CH = { arc: 1, ch: 3 }
const THRESHOLD = 8

d('L3 pipeline 真 LLM 冒烟(需 DEEPSEEK_API_KEY)', () => {
  it('简单章(1:1)→ 路由 l1、无片段、能产出、gate 不漏真名', async () => {
    const client = new DeepSeekClient({ apiKey: KEY! })
    const brief = getChapterBrief(1, 1)
    const r = await createL3Pipeline(client, { complexityThreshold: THRESHOLD }).run(brief)
    expect(r.route).toBe('l1')
    expect(r.segments).toBeUndefined()
    expect(r.finalDraft.length).toBeGreaterThan(50)
    expect(runCanonGate(r.finalDraft, brief.canonPacket).trueNameLeak).toBe(false)
  }, 180_000)

  it('难章 → 路由 l2b、有片段、能产出、gate 不漏真名', async () => {
    const client = new DeepSeekClient({ apiKey: KEY! })
    const brief = getChapterBrief(COMPLEX_CH.arc, COMPLEX_CH.ch)
    const r = await createL3Pipeline(client, { complexityThreshold: THRESHOLD }).run(brief)
    expect(r.route).toBe('l2b')
    expect(r.segments && r.segments.length).toBeGreaterThan(0)
    expect(r.finalDraft.length).toBeGreaterThan(50)
    expect(runCanonGate(r.finalDraft, brief.canonPacket).trueNameLeak).toBe(false)
  }, 240_000)
})
