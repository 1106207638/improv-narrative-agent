import { describe, it, expect } from 'vitest'
import { getChapterBrief } from '../brief'

describe('getChapterBrief', () => {
  it('取 Arc1 c1 brief:含真实 skeleton / canonEvents / styleAnchors / canonPacket', () => {
    const b = getChapterBrief(1, 1)
    expect(b.arc).toBe(1)
    expect(b.chapterIndex).toBe(1)
    expect(b.title).toBe('醒')
    // skeleton:由本章 sections 的 slot.skeleton 拼成,含 c1 开场关键意象
    expect(b.skeleton).toContain('失忆')
    expect(b.skeleton.length).toBeGreaterThan(100)
    // 必触发 Canon 事件:c1 实数据以 'C-1:' 开头
    expect(b.arcSegmentCanonEvents.length).toBeGreaterThan(0)
    expect(b.arcSegmentCanonEvents[0]).toContain('C-1')
    // 文风 anchor:selectStyleAnchorsForChapter(1) 同章全取,arc/chapter 命中
    expect(b.styleAnchors.length).toBeGreaterThan(0)
    expect(b.styleAnchors.every((a) => a.chapter <= 1)).toBe(true)
    // canon packet:含 header 坐标(供 checker 解析 arc/chapter)
    expect(b.canonPacket).toContain('Arc 1 第1章')
    // sectPath 默认 qingsong
    expect(b.sectPath).toBe('qingsong')
  })

  it('NPC 指示:c1 第2段含「神秘老人」+ toneHint', () => {
    const b = getChapterBrief(1, 1)
    const oldMan = b.npcDirectives.find((n) => n.name === '神秘老人')
    expect(oldMan).toBeTruthy()
    expect(oldMan!.toneHint.length).toBeGreaterThan(0)
  })

  it('canonPacket 解禁前不含主角真名「沈无忧」(防剧透,c1 应模糊)', () => {
    const b = getChapterBrief(1, 1)
    expect(b.canonPacket.includes('沈无忧')).toBe(false)
  })

  it('未知 arc/chapter 抛错(章节不存在)', () => {
    expect(() => getChapterBrief(1, 999)).toThrow(/找不到|不存在|c999/i)
  })

  it('支持指定 sectPath', () => {
    const b = getChapterBrief(1, 1, 'luoyan')
    expect(b.sectPath).toBe('luoyan')
  })
})
