import { describe, it, expect } from 'vitest'
import { parseImprovArgs } from '../cli'

describe('parseImprovArgs', () => {
  it('解析 --improv arc:ch:nodeId --choice "文本"', () => {
    const r = parseImprovArgs(['--improv', '1:1:c1-old-man-first-meet', '--choice', '我抬头看他'])
    expect(r).toEqual({
      arc: 1,
      chapterIndex: 1,
      nodeId: 'c1-old-man-first-meet',
      playerChoice: '我抬头看他',
    })
  })
  it('缺 --choice → 抛错', () => {
    expect(() => parseImprovArgs(['--improv', '1:1:x'])).toThrow(/choice/)
  })
  it('--improv 格式错(非 a:b:c)→ 抛错', () => {
    expect(() => parseImprovArgs(['--improv', '1-1-x', '--choice', 'y'])).toThrow(/improv/)
  })
})
