import { describe, it, expect } from 'vitest'

// sentinel:证明 vitest include 已覆盖 agent-lab/**;
// 同时验证 agent-lab 能 import 仓库根的 utils(相对路径解析正确)。
import { ARC1_CHAPTERS } from '../../utils/content'

describe('agent-lab scaffold', () => {
  it('vitest 能发现 agent-lab 测试并跑到这里', () => {
    expect(true).toBe(true)
  })
  it('agent-lab 可 import utils/content 的 ARC1_CHAPTERS', () => {
    expect(Array.isArray(ARC1_CHAPTERS)).toBe(true)
    expect(ARC1_CHAPTERS.length).toBeGreaterThan(0)
    expect(ARC1_CHAPTERS[0].chapterIndex).toBe(1)
  })
})
