export type RiskLevel = 'high' | 'mid' | 'low'

export type FilterBucket = 'red' | 'orange' | 'green' | 'passthrough'

export interface KeywordFilterResult {
  bucket: FilterBucket
  hitKeywords: string[]
  shouldCallL2: boolean
  shouldCallL3: boolean
  whitelistMatched: boolean
}

export interface L2ClassifyResult {
  hasRisk: boolean
  confidence: number
  reasoning: string
}

export interface L3GradeResult {
  level: RiskLevel
  confidence: number
  triggeredKeywords: string[]
  isRoleplay: boolean
  recommendedAction: 'fullscreen_modal' | 'npc_concern' | 'passthrough'
  npcResponseHint: string
  reasoning: string
}
