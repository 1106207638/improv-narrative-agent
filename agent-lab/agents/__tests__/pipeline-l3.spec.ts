import { describe, it, expect } from 'vitest'
import { createL3Pipeline } from '../pipeline-l3'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'

const BASE: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [], styleAnchors: [], canonPacket: '[Canon - Arc 1 第1章]', sectPath: 'qingsong',
}
// score = 0*2+1 = 1 < 18 → simple
const SIMPLE_BRIEF: ChapterBrief = BASE
// score = 9*2+1 = 19 >= 18 → complex
const COMPLEX_BRIEF: ChapterBrief = {
  ...BASE,
  npcDirectives: Array.from({ length: 9 }, (_, i) => ({ name: `npc${i}`, toneHint: 't' })),
}

const SIMPLE_PLAN = '{"beats":[{"goal":"开场","constraints":[]}]}' // 无 type(L1 baseline)
const THREE_BEATS = JSON.stringify({
  beats: [
    { goal: '对话拍', constraints: [], type: 'dialogue' },
    { goal: '动作拍', constraints: [], type: 'action' },
    { goal: '描写拍', constraints: [], type: 'description' },
  ],
})

/**
 * 脚本化 mock:按 SYSTEM 关键词分派。分派顺序规则:
 * 专家 → 编辑 → 写手 → 修订 → 导演 → 评审(writer 含「写手+导演」先判写手;reviser 含「修订+评审」先判修订)。
 * critic 序列可脚本化 pass + coherence(Decider 依赖 coherence)。
 */
function scriptedClient(
  critics: Array<{ pass: boolean; coherence?: number }>,
  plannerJson: string,
): { client: LLMClient; calls: string[] } {
  const calls: string[] = []
  let criticIdx = 0
  const client: LLMClient = {
    async chat(messages: ChatMessage[]) {
      const sys = messages[0]?.content ?? ''
      if (sys.includes('对话专家')) { calls.push('expert:dialogue'); return { content: '【对话段】' } }
      if (sys.includes('动作专家')) { calls.push('expert:action'); return { content: '【动作段】' } }
      if (sys.includes('描写专家')) { calls.push('expert:description'); return { content: '【描写段】' } }
      if (sys.includes('编辑')) { calls.push('editor'); return { content: '【缝合整章】' } }
      if (sys.includes('写手')) { calls.push('writer'); return { content: '【L1初稿】' } }
      if (sys.includes('修订')) { calls.push('reviser'); return { content: '【修订整章】' } }
      if (sys.includes('导演')) { calls.push('planner'); return { content: plannerJson } }
      if (sys.includes('评审')) {
        const c = critics[Math.min(criticIdx, critics.length - 1)]
        criticIdx++
        calls.push(`critic:${c.pass}`)
        return {
          content: JSON.stringify({
            pass: c.pass,
            issues: c.pass ? [] : ['改'],
            dimensions: { coherence: c.coherence ?? 4, styleFit: 4, canonCompliance: 5, engagement: 4 },
          }),
        }
      }
      throw new Error('unexpected system: ' + sys.slice(0, 20))
    },
  }
  return { client, calls }
}

describe('createL3Pipeline', () => {
  it('simple 章 → 走 L1 路径(planner+writer,无片段),首评 pass 即停', async () => {
    const { client, calls } = scriptedClient([{ pass: true }], SIMPLE_PLAN)
    const r = await createL3Pipeline(client).run(SIMPLE_BRIEF)
    expect(r.route).toBe('l1')
    expect(calls).toEqual(['planner', 'writer', 'critic:true'])
    expect(r.finalDraft).toBe('【L1初稿】')
    expect(r.segments).toBeUndefined()
    expect(r.actions).toEqual([])
    expect(r.rounds).toBe(0)
  })

  it('complex 章 → 走 L2-b 生成(produceSegments+裸拼),首评 pass 即停', async () => {
    const { client, calls } = scriptedClient([{ pass: true }], THREE_BEATS)
    const r = await createL3Pipeline(client).run(COMPLEX_BRIEF)
    expect(r.route).toBe('l2b')
    expect(calls).toEqual(['planner', 'expert:dialogue', 'expert:action', 'expert:description', 'critic:true'])
    expect(r.finalDraft).toBe('【对话段】\n\n【动作段】\n\n【描写段】') // 初始裸拼
    expect(r.segments).toEqual(['【对话段】', '【动作段】', '【描写段】'])
    expect(r.expertHits).toEqual({ dialogue: 1, action: 1, description: 1 })
    expect(r.actions).toEqual([])
    expect(r.rounds).toBe(0)
  })

  it('complex + coherence 低 → restitch(Editor 缝合),二评 pass 停', async () => {
    const { client, calls } = scriptedClient([{ pass: false, coherence: 2 }, { pass: true }], THREE_BEATS)
    const r = await createL3Pipeline(client).run(COMPLEX_BRIEF)
    expect(r.route).toBe('l2b')
    expect(calls).toContain('editor')
    expect(r.actions).toEqual(['restitch'])
    expect(r.finalDraft).toBe('【缝合整章】')
    expect(r.rounds).toBe(1)
    expect(r.critiques).toHaveLength(2)
  })

  it('complex + coherence 高但不 pass → revise(Reviser 定向改),二评 pass 停', async () => {
    const { client, calls } = scriptedClient([{ pass: false, coherence: 5 }, { pass: true }], THREE_BEATS)
    const r = await createL3Pipeline(client).run(COMPLEX_BRIEF)
    expect(calls).not.toContain('editor')
    expect(calls.filter((c) => c === 'reviser').length).toBe(1)
    expect(r.actions).toEqual(['revise'])
    expect(r.finalDraft).toBe('【修订整章】')
    expect(r.rounds).toBe(1)
    expect(r.critiques).toHaveLength(2)
  })

  it('coherenceFloor 透传:floor=5 时 coherence=4 触发 restitch(默认 floor=3 同条件会 revise)', async () => {
    // 默认 floor=3 时 coherence=4 > 3 → revise(见上一用例 coherence=5 的同类行为);
    // 自定义 floor=5 时 coherence=4 <= 5 且 hasSegments → restitch。证明 coherenceFloor 透传到 Decider 生效。
    const { client, calls } = scriptedClient([{ pass: false, coherence: 4 }, { pass: true }], THREE_BEATS)
    const r = await createL3Pipeline(client, { coherenceFloor: 5 }).run(COMPLEX_BRIEF)
    expect(calls).toContain('editor')
    expect(r.actions).toEqual(['restitch'])
    expect(r.finalDraft).toBe('【缝合整章】')
  })

  it('simple(L1)+ coherence 低不 pass → revise(无片段,永不 restitch)', async () => {
    const { client, calls } = scriptedClient([{ pass: false, coherence: 1 }, { pass: true }], SIMPLE_PLAN)
    const r = await createL3Pipeline(client).run(SIMPLE_BRIEF)
    expect(r.route).toBe('l1')
    expect(calls).not.toContain('editor')
    expect(r.actions).toEqual(['revise'])
    expect(r.finalDraft).toBe('【修订整章】')
  })

  it('恒不 pass → 反思循环到 maxReflectRounds=3 硬上限停', async () => {
    const { client, calls } = scriptedClient(
      [{ pass: false, coherence: 5 }, { pass: false, coherence: 5 }, { pass: false, coherence: 5 }, { pass: false, coherence: 5 }],
      THREE_BEATS,
    )
    const r = await createL3Pipeline(client, { maxReflectRounds: 3 }).run(COMPLEX_BRIEF)
    expect(r.rounds).toBe(3)
    expect(r.actions).toEqual(['revise', 'revise', 'revise'])
    // critic 调用 = 初评 + 3 复评 = 4
    expect(calls.filter((c) => c.startsWith('critic')).length).toBe(4)
    expect(r.critiques).toHaveLength(4)
  })

  it('阈值可配:高复杂度 brief 在高 threshold 下被判 simple 走 L1', async () => {
    const { client, calls } = scriptedClient([{ pass: true }], SIMPLE_PLAN)
    // COMPLEX_BRIEF score=19;threshold=20 → simple → L1 路径
    const r = await createL3Pipeline(client, { complexityThreshold: 20 }).run(COMPLEX_BRIEF)
    expect(r.route).toBe('l1')
    expect(calls).toEqual(['planner', 'writer', 'critic:true'])
  })

  it('complex 恒 coherence 低 → 重复 restitch 到硬上限(原始 segments 重缝,硬上限兜底)', async () => {
    const { client } = scriptedClient(
      [{ pass: false, coherence: 1 }, { pass: false, coherence: 1 }, { pass: false, coherence: 1 }, { pass: false, coherence: 1 }],
      THREE_BEATS,
    )
    const r = await createL3Pipeline(client, { maxReflectRounds: 3 }).run(COMPLEX_BRIEF)
    expect(r.actions).toEqual(['restitch', 'restitch', 'restitch']) // coherence 1<=3 每轮重缝,硬上限兜底
    expect(r.rounds).toBe(3)
    expect(r.critiques).toHaveLength(4)
  })

  it('非法数值 option(NaN/负/非整数 maxReflectRounds 或 NaN/Infinity 阈值)fail-fast 抛错', () => {
    const { client } = scriptedClient([{ pass: true }], SIMPLE_PLAN)
    expect(() => createL3Pipeline(client, { maxReflectRounds: NaN })).toThrow(/maxReflectRounds/)
    expect(() => createL3Pipeline(client, { maxReflectRounds: -1 })).toThrow(/maxReflectRounds/)
    expect(() => createL3Pipeline(client, { maxReflectRounds: 2.5 })).toThrow(/maxReflectRounds/)
    expect(() => createL3Pipeline(client, { complexityThreshold: Number.POSITIVE_INFINITY })).toThrow(/complexityThreshold/)
    expect(() => createL3Pipeline(client, { coherenceFloor: NaN })).toThrow(/coherenceFloor/)
  })
})
