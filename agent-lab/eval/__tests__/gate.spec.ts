import { describe, it, expect } from 'vitest'
import { runCanonGate } from '../gate'
import { buildCanonPacket } from '../../../utils/rag/canon-packet'

describe('runCanonGate', () => {
  const c1Packet = buildCanonPacket(1, 1, 'qingsong') // Arc1 c1:真名全禁

  it('干净正文:pass=true,无 violation', () => {
    const r = runCanonGate('少年握紧胸前温热的玉佩,望向云雾缭绕的山门。', c1Packet)
    expect(r.pass).toBe(true)
    expect(r.violations).toHaveLength(0)
    expect(r.trueNameLeak).toBe(false)
  })

  it('解禁前泄漏主角真名「沈无忧」:pass=false + trueNameLeak=true', () => {
    const r = runCanonGate('那人低声唤出「沈无忧」三字。', c1Packet)
    expect(r.pass).toBe(false)
    expect(r.trueNameLeak).toBe(true)
    expect(r.violations.some((v) => v.category === '真名泄露')).toBe(true)
  })

  it('现代词汇泄漏:pass=false,但 trueNameLeak=false(非真名类)', () => {
    const r = runCanonGate('他掏出手机看了一眼。', c1Packet)
    expect(r.pass).toBe(false)
    expect(r.trueNameLeak).toBe(false)
    expect(r.violations.some((v) => v.category === '现代词汇')).toBe(true)
  })

  it('解禁后(Arc3 c16)出现「沈无忧」:pass=true(已揭晓合法)', () => {
    const c16Packet = buildCanonPacket(3, 16, 'qingsong')
    const r = runCanonGate('老人低声道:你本名沈无忧。', c16Packet)
    expect(r.pass).toBe(true)
    expect(r.trueNameLeak).toBe(false)
  })
})
