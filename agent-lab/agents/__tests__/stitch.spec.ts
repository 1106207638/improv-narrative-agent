import { describe, it, expect } from 'vitest'
import { concatStitch } from '../stitch'

describe('concatStitch', () => {
  it('按序拼接,段间空行分隔', () => {
    expect(concatStitch(['第一段', '第二段', '第三段'])).toBe('第一段\n\n第二段\n\n第三段')
  })
  it('过滤空白段(避免多余空行)', () => {
    expect(concatStitch(['有内容', '   ', '', '又一段'])).toBe('有内容\n\n又一段')
  })
  it('单段原样返回', () => {
    expect(concatStitch(['只有一段'])).toBe('只有一段')
  })
  it('全空 → 空串', () => {
    expect(concatStitch(['', '  '])).toBe('')
  })
})
