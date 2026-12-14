/**
 * 确定性真名 gate —— 包 utils/rag/canon-checker 的 checkCanonViolations。
 * 零 LLM、零 async:真名 0 泄漏这类确定性的事不交给概率。
 */
import { checkCanonViolations } from '../../utils/rag/canon-checker'
import type { Violation } from '../../utils/rag/types'

export interface GateResult {
  /** violations 为空即通过 */
  pass: boolean
  violations: Violation[]
  /** 是否含「真名泄露」类(最重,单独标出供报告突出) */
  trueNameLeak: boolean
}

/**
 * @param generatedText LLM 最终叙事正文(绝不可传 skeleton/packet 文本,否则误报)
 * @param canonPacket   buildCanonPacket 产出的 packet 字符串(供 checker 取 arc/chapter gate)
 */
export function runCanonGate(generatedText: string, canonPacket: string): GateResult {
  const violations = checkCanonViolations(generatedText, canonPacket)
  return {
    pass: violations.length === 0,
    violations,
    trueNameLeak: violations.some((v) => v.category === '真名泄露'),
  }
}
