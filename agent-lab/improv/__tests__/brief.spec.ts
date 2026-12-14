import { describe, it, expect } from 'vitest'
import { buildImprovBrief } from '../brief'
import { ARC1_CHAPTERS } from '../../../utils/content'

describe('buildImprovBrief', () => {
  it('从真实 c1 第一个 slot 构出 brief,关键字段非空', () => {
    const firstSlot = ARC1_CHAPTERS[0].sections[0].slots[0]
    const b = buildImprovBrief({ arc: 1, chapterIndex: 1, nodeId: firstSlot.id, playerChoice: '我抬头看他' })
    expect(b.nodeId).toBe(firstSlot.id)
    expect(b.nodeSkeleton).toBe(firstSlot.skeleton)
    expect(b.playerChoice).toBe('我抬头看他')
    expect(b.canonPacket.length).toBeGreaterThan(0)
    expect(Array.isArray(b.styleAnchors)).toBe(true)
    expect(b.sectPath).toBe('qingsong')
  })

  it('rejoinHint 取下一个 slot 的 skeleton;末节点为空串', () => {
    const sec = ARC1_CHAPTERS[0].sections[0]
    const b0 = buildImprovBrief({ arc: 1, chapterIndex: 1, nodeId: sec.slots[0].id, playerChoice: 'x' })
    expect(b0.rejoinHint).toBe(sec.slots[1]?.skeleton ?? '')
  })

  it('未知 nodeId 抛错', () => {
    expect(() => buildImprovBrief({ arc: 1, chapterIndex: 1, nodeId: 'no-such', playerChoice: 'x' }))
      .toThrow(/nodeId/)
  })

  it('canonPacket 用裁剪版:不含当前章 newFacts', () => {
    // probe:c1 newFacts[0] 前12字「主角失忆，醒于青鸾」
    // 该条不含被 sanitize 替换的真名词,full packet 原样出现、cripped 版不含
    const c1Facts = ARC1_CHAPTERS[0].newFacts
    const firstSlot = ARC1_CHAPTERS[0].sections[0].slots[0]
    const b = buildImprovBrief({ arc: 1, chapterIndex: 1, nodeId: firstSlot.id, playerChoice: 'x' })
    expect(b.canonPacket).not.toContain(c1Facts[0].slice(0, 12))
  })
})
