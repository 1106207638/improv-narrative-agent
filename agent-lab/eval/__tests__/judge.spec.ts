import { describe, it, expect } from 'vitest'
import { createJudge } from '../judge'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [], styleAnchors: [
    { entityId: 'a1', arc: 1, chapter: 1, text: '你是被自己的心跳吵醒的。', spoilerLevel: 1 },
  ],
  canonPacket: '[确定性 Canon 事实包 - Arc 1 第1章]', sectPath: 'qingsong',
}
function mockClient(content: string, capture?: (m: ChatMessage[]) => void): LLMClient {
  return { async chat(messages) { capture?.(messages); return { content } } }
}

describe('createJudge', () => {
  it('解析 4 维分数 + 理由 + 计算均分', async () => {
    const json = JSON.stringify({
      coherence: { score: 4, reason: '推进清晰' },
      styleFit: { score: 5, reason: '笔调贴合' },
      canonCompliance: { score: 5, reason: '无穿帮' },
      engagement: { score: 3, reason: '略平' },
    })
    const r = await createJudge(mockClient(json)).run({ brief: BRIEF, finalDraft: '正文' })
    expect(r.dimensions).toEqual({ coherence: 4, styleFit: 5, canonCompliance: 5, engagement: 3 })
    expect(r.reasons.engagement).toBe('略平')
    expect(r.average).toBeCloseTo((4 + 5 + 5 + 3) / 4, 5)
  })

  it('容忍裹 fence 的脏 JSON', async () => {
    const raw = '```json\n' + JSON.stringify({
      coherence: { score: 3, reason: 'x' }, styleFit: { score: 3, reason: 'x' },
      canonCompliance: { score: 3, reason: 'x' }, engagement: { score: 3, reason: 'x' },
    }) + '\n```'
    const r = await createJudge(mockClient(raw)).run({ brief: BRIEF, finalDraft: 'x' })
    expect(r.average).toBe(3)
  })

  it('judge system prompt 与生成 agent 不同(独立评判,防自偏)', async () => {
    let captured: ChatMessage[] = []
    const json = JSON.stringify({
      coherence: { score: 5, reason: '' }, styleFit: { score: 5, reason: '' },
      canonCompliance: { score: 5, reason: '' }, engagement: { score: 5, reason: '' },
    })
    await createJudge(mockClient(json, (m) => (captured = m))).run({ brief: BRIEF, finalDraft: '待评正文ABC' })
    const sys = captured[0]?.content ?? ''
    // judge 是「评委/评审打分」,不是「写手/导演」
    expect(sys).toMatch(/评委|评分|judge|打分/i)
    expect(sys).not.toMatch(/你是一名玄幻修真小说写手|你是一名玄幻修真小说的「导演」/)
    // 正文与文风参考都进了 prompt(judge 据此评 styleFit)
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('待评正文ABC')
    expect(joined).toContain('你是被自己的心跳吵醒的')
  })

  it('数值越界(>5 / <1 / 非整数)抛错,不静默 clamp(越界视为评分格式违约)', async () => {
    const mk = (c: number) =>
      `{"coherence":{"score":${c}},"styleFit":{"score":3},"canonCompliance":{"score":3},"engagement":{"score":3}}`
    for (const bad of [9, 0, 3.5, -1]) {
      await expect(createJudge(mockClient(mk(bad))).run({ brief: BRIEF, finalDraft: 'x' }))
        .rejects.toThrow(/score|整数|schema/i)
    }
  })

  it('维度缺失/score 非数值时抛错,不静默归 1(防 judge schema 失败伪装成「正文很差」污染标尺)', async () => {
    // 缺 3 个维度:旧实现会把缺的维度 clamp(undefined) 静默归 1
    await expect(createJudge(mockClient('{"coherence":{"score":4,"reason":"x"}}')).run({ brief: BRIEF, finalDraft: 'x' }))
      .rejects.toThrow(/维度|score|schema/i)
    // 空对象(judge 完全跑偏但回了合法 JSON)
    await expect(createJudge(mockClient('{}')).run({ brief: BRIEF, finalDraft: 'x' }))
      .rejects.toThrow(/维度|score|schema/i)
    // score 是非数值垃圾
    await expect(createJudge(mockClient('{"coherence":{"score":"好"},"styleFit":{"score":3},"canonCompliance":{"score":3},"engagement":{"score":3}}')).run({ brief: BRIEF, finalDraft: 'x' }))
      .rejects.toThrow(/维度|score|schema/i)
    // null / 空串 / 布尔:Number() 会把它们静默转成 0/1,必须也抛错(交叉审查发现的遗漏)
    for (const bad of ['null', '""', 'false']) {
      await expect(createJudge(mockClient(`{"coherence":{"score":${bad}},"styleFit":{"score":3},"canonCompliance":{"score":3},"engagement":{"score":3}}`)).run({ brief: BRIEF, finalDraft: 'x' }))
        .rejects.toThrow(/维度|score|schema/i)
    }
  })

  it('完全无法解析的输出抛错', async () => {
    await expect(createJudge(mockClient('judge 坏了,没给 JSON')).run({ brief: BRIEF, finalDraft: 'x' }))
      .rejects.toThrow(/parseLenient|解析|parse/i)
  })

  it('解析 critique-first 输出(reasons 读 critique 字段)', async () => {
    const json = JSON.stringify({
      coherence: { critique: '转场略突兀', score: 4 },
      styleFit: { critique: '句法贴合', score: 5 },
      canonCompliance: { critique: '无穿帮', score: 5 },
      engagement: { critique: '钩子偏弱', score: 3 },
    })
    const r = await createJudge(mockClient(json)).run({ brief: BRIEF, finalDraft: '正文' })
    expect(r.dimensions).toEqual({ coherence: 4, styleFit: 5, canonCompliance: 5, engagement: 3 })
    expect(r.reasons.coherence).toBe('转场略突兀')
    expect(r.reasons.engagement).toBe('钩子偏弱')
  })

  it('JUDGE_SYSTEM 含评分量规与 critique-first 指令(挑刺优先)', async () => {
    let captured: ChatMessage[] = []
    const json = JSON.stringify({
      coherence: { critique: '', score: 5 }, styleFit: { critique: '', score: 5 },
      canonCompliance: { critique: '', score: 5 }, engagement: { critique: '', score: 5 },
    })
    await createJudge(mockClient(json, (m) => (captured = m))).run({ brief: BRIEF, finalDraft: 'x' })
    const sys = captured[0]?.content ?? ''
    expect(sys).toMatch(/评分量规|锚点/)        // 有 rubric
    expect(sys).toMatch(/先.*缺陷/)              // critique-first
    expect(sys).toContain('5=')                  // 锚点分级
  })
})
