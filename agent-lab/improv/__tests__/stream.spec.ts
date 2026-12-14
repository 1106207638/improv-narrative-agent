import { describe, it, expect } from 'vitest'
import { streamReplay } from '../stream'

async function collect(gen: AsyncGenerator<string>): Promise<string> {
  let out = ''
  for await (const c of gen) out += c
  return out
}

describe('streamReplay', () => {
  it('逐字 yield,拼接 === 原文', async () => {
    const text = '你抬起头,屋梁上蛛丝轻轻晃。'
    expect(await collect(streamReplay(text, { charDelayMs: 0 }))).toBe(text)
  })
  it('空串 → 不 yield', async () => {
    let n = 0
    for await (const _ of streamReplay('', { charDelayMs: 0 })) n++
    expect(n).toBe(0)
  })
})
