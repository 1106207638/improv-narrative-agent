import { describe, it, expect } from 'vitest'
import { assessComplexity } from '../assessor'
import type { ChapterBrief } from '../../data/brief'

/** 造一个指定 npc/canon 数量的 brief(其余字段占位,不影响复杂度公式) */
function brief(npc: number, canon: number): ChapterBrief {
  return {
    arc: 1, chapterIndex: 1, title: 't', mainEvent: 'm', skeleton: 's',
    arcSegmentCanonEvents: Array.from({ length: canon }, (_, i) => `C-${i}`),
    npcDirectives: Array.from({ length: npc }, (_, i) => ({ name: `n${i}`, toneHint: 't' })),
    styleAnchors: [], canonPacket: 'p', sectPath: 'qingsong',
  }
}

describe('assessComplexity', () => {
  it('低复杂度(score < 阈值)判 simple', () => {
    expect(assessComplexity(brief(0, 1))).toBe('simple') // 0*2+1=1
    expect(assessComplexity(brief(2, 3))).toBe('simple') // 2*2+3=7
  })

  it('高复杂度(score >= 阈值)判 complex', () => {
    expect(assessComplexity(brief(9, 1))).toBe('complex')  // 9*2+1=19
    expect(assessComplexity(brief(10, 7))).toBe('complex') // 10*2+7=27(≈难章 c34)
  })

  it('score 恰等于阈值时判 complex(>= 边界)', () => {
    expect(assessComplexity(brief(8, 2))).toBe('complex') // 8*2+2=18 == 默认阈值
  })

  it('npc 权重为 2、canon 权重为 1(公式 = npc*2 + canon)', () => {
    // npc=1,canon=0 → score=2;npc=0,canon=2 → score=2;两者同分
    expect(assessComplexity(brief(1, 0), { threshold: 2 })).toBe('complex') // 1*2+0=2 >= 2
    expect(assessComplexity(brief(0, 2), { threshold: 2 })).toBe('complex') // 0*2+2=2 >= 2
    expect(assessComplexity(brief(0, 1), { threshold: 2 })).toBe('simple')  // 0*2+1=1 < 2
  })

  it('阈值可配:同一 brief 在不同阈值下分流', () => {
    const b = brief(9, 1) // score=19
    expect(assessComplexity(b, { threshold: 20 })).toBe('simple')  // 19 < 20
    expect(assessComplexity(b, { threshold: 18 })).toBe('complex') // 19 >= 18
  })
})
