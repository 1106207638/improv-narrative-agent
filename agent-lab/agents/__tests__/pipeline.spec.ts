import { describe, it, expect } from 'vitest'
import { createPipeline } from '../pipeline'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [], styleAnchors: [], canonPacket: '[确定性 Canon 事实包 - Arc 1 第1章]', sectPath: 'qingsong',
}

/**
 * 脚本化 mock:按 system prompt 里的角色关键词分派返回值。
 * 用一个可变 critic 序列模拟「先不过、后通过」。
 */
function scriptedClient(criticPasses: boolean[]): { client: LLMClient; calls: string[] } {
  const calls: string[] = []
  let criticIdx = 0
  let writerCount = 0
  const client: LLMClient = {
    async chat(messages: ChatMessage[]) {
      const sys = messages[0]?.content ?? ''
      // 注意:匹配顺序必须"更具体的词先"以防交叉污染:
      // - WRITER_SYSTEM 含「写手」但也含「导演」(「按导演给的 beat 计划」)
      // - REVISER_SYSTEM 含「修订」但也含「评审」(「评审的问题清单」)
      // 故先判 写手/修订,再判 导演/评审。
      if (sys.includes('写手')) {
        calls.push('writer')
        return { content: `初稿v${++writerCount}` }
      }
      if (sys.includes('修订')) {
        calls.push('reviser')
        return { content: `修订v${++writerCount}` }
      }
      if (sys.includes('导演')) {
        calls.push('planner')
        return { content: '{"beats":[{"goal":"开场","constraints":[]}]}' }
      }
      if (sys.includes('评审')) {
        const pass = criticPasses[Math.min(criticIdx, criticPasses.length - 1)]
        criticIdx++
        calls.push(`critic:${pass}`)
        return { content: JSON.stringify({ pass, issues: pass ? [] : ['改这里'], dimensions: { coherence: 4, styleFit: 4, canonCompliance: 5, engagement: 4 } }) }
      }
      throw new Error('unexpected system: ' + sys.slice(0, 20))
    },
  }
  return { client, calls }
}

describe('createPipeline', () => {
  it('Critic 首轮即 pass:无 Reviser,rounds=0', async () => {
    const { client, calls } = scriptedClient([true])
    const r = await createPipeline(client).run(BRIEF)
    expect(r.rounds).toBe(0)
    expect(r.critiques).toHaveLength(1)
    expect(r.finalDraft).toBe('初稿v1')
    expect(calls).toEqual(['planner', 'writer', 'critic:true'])
  })

  it('Critic 首轮不过、二轮 pass:跑 1 次 Reviser,rounds=1,finalDraft=修订版', async () => {
    const { client, calls } = scriptedClient([false, true])
    const r = await createPipeline(client, { maxReviseRounds: 2 }).run(BRIEF)
    expect(r.rounds).toBe(1)
    expect(r.critiques).toHaveLength(2)
    expect(r.finalDraft).toBe('修订v2')
    expect(calls).toEqual(['planner', 'writer', 'critic:false', 'reviser', 'critic:true'])
  })

  it('Critic 一直不过:到 maxReviseRounds=2 上限即停(不无限循环)', async () => {
    const { client, calls } = scriptedClient([false, false, false, false])
    const r = await createPipeline(client, { maxReviseRounds: 2 }).run(BRIEF)
    expect(r.rounds).toBe(2)
    // critic 调用 = 初评 + 2 轮复评 = 3;reviser = 2
    expect(calls.filter((c) => c.startsWith('critic')).length).toBe(3)
    expect(calls.filter((c) => c === 'reviser').length).toBe(2)
    expect(r.finalDraft).toBe('修订v3') // 初稿v1 → 修订v2 → 修订v3
  })

  it('默认 maxReviseRounds=2', async () => {
    const { client } = scriptedClient([false, false, false, false, false])
    const r = await createPipeline(client).run(BRIEF)
    expect(r.rounds).toBe(2)
  })

  it('L1 pipeline 不产出 L2-b 扩展字段(segments/expertHits 为 undefined)', async () => {
    const { client } = scriptedClient([true])
    const r = await createPipeline(client).run(BRIEF)
    expect(r.segments).toBeUndefined()
    expect(r.expertHits).toBeUndefined()
    expect(r.finalDraft).toBe('初稿v1') // 原行为不变
  })

  it('L1 pipeline 不产出 L3 扩展字段(route/actions 为 undefined)', async () => {
    const { client } = scriptedClient([true])
    const r = await createPipeline(client).run(BRIEF)
    expect(r.route).toBeUndefined()
    expect(r.actions).toBeUndefined()
  })
})
