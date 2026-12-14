/** beat 的内容类型(Orchestrator 标注,用于路由到对应专家) */
export type BeatType = 'dialogue' | 'action' | 'description'
/** 专家角色(当前与 BeatType 同值;routeBeat 负责映射,保留为未来"拆细/合并专家"的扩展点) */
export type ExpertRole = 'dialogue' | 'action' | 'description'

export interface Beat {
  goal: string
  constraints: string[]
  /** Orchestrator 标注的内容类型;缺失/非法由 planner 解析时兜底为 'description' */
  type: BeatType
}
export interface BeatPlan {
  beats: Beat[]
}

/** Critic 维度自评(1-5);与 eval/judge 的维度同名,便于对照 */
export interface CritiqueDimensions {
  coherence: number
  styleFit: number
  canonCompliance: number
  engagement: number
}
export interface Critique {
  /** 是否判定可通过(无需再修) */
  pass: boolean
  /** 问题清单(每条一句话) */
  issues: string[]
  /** 维度自评 */
  dimensions: CritiqueDimensions
}
