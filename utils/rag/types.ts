/**
 * utils/rag/types.ts
 *
 * RAG 三层架构公用类型定义。
 *
 * Layer 1: CanonPacket — 确定性 Canon 事实层（零 embedding）
 * Layer 2: RagChunkPayload — 散文索引 chunk（Qdrant 存储用）
 * Layer 3: Violation — 生成后 Canon 校验结果（与 prompt-e/types.ts 的 Violation 对齐）
 */

// ---------------------------------------------------------------------------
// Layer 3 Violation — 重用 prompt-e 的 ViolationCategory 枚举，避免类型漂移
// ---------------------------------------------------------------------------

export type ViolationCategory =
  | '真名泄露'
  | '现代词汇'
  | '越界结果'
  | '境界越级'
  | '心理风险'
  | 'AI身份泄露'
  | 'Canon必守事实'
  | '章节骨架'
  | '人物前后矛盾'
  | '其他'

export interface Violation {
  category: ViolationCategory
  detail: string
  severity: 'P0' | 'P1' | 'P2'
}

// ---------------------------------------------------------------------------
// Layer 1 CanonPacket — 五区块结构体（纯字符串，注入 system prompt）
// ---------------------------------------------------------------------------

/** buildCanonPacket 内部使用的结构化表示，最终序列化为 string */
export interface CanonPacketData {
  /** 区块 1: 人物状态（主角化名 / 境界 / 真名 gate） */
  characterState: string
  /** 区块 2: 物件状态（翰离玉 / 镜纹符片等） */
  itemState: string
  /** 区块 3: 门派（按 sectPath 稳定 ID 取的完整门派记录） */
  sectInfo: string
  /** 区块 4: 时间线（截至当前章的 newFacts 累计 + 未发生事件） */
  timeline: string
  /** 区块 5: revealed / forbidden facts（必守 Canon 黑白名单） */
  revealedAndForbidden: string
}

// ---------------------------------------------------------------------------
// Layer 2 RagChunkPayload — 散文索引 chunk schema（Qdrant payload 结构）
// ---------------------------------------------------------------------------

export interface RagChunkPayload {
  type: 'prose'
  entityId: string
  arc: number
  chapter: number
  sect?: string
  spoilerLevel: number
  text: string
}
