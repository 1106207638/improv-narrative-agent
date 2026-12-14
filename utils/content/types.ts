/** 章节内容类型(Arc 1-5 共 35 章) */

export interface NpcDirective {
  name: string
  /** 此 NPC 在本章应表达的核心情绪 / 台词倾向(供 Prompt G 用) */
  toneHint: string
  /** 关系增量(可正可负),走完本章后应用到 relations */
  affectionDelta?: number
  trustDelta?: number
}

export interface SkeletonSlot {
  /** slot id, 章内唯一,如 "c1-opening" / "c1-old-man-first-meet" */
  id: string
  /** 这一段的骨架文案(给 Prompt A 当 narrationOverride 或 fewshot) */
  skeleton: string
  /** 是否允许 LLM 即兴扩写(false = 必须按骨架放,true = 可润色)*/
  allowImprovise: boolean
}

export interface ChapterSection {
  index: number
  title: string
  /** 段落骨架(20% 半涌现的 20 部分),LLM 在此基础上扩 300-800 字 */
  slots: SkeletonSlot[]
  /** 本段触发的 NPC 出场指示 */
  npcs: NpcDirective[]
  /** 本段触发的元命令 hints(给玩家提示) */
  metaHints?: string[]
}

export interface Chapter {
  arcNumber: number
  chapterIndex: number
  title: string
  /** 本章 dossier seed(写入 ChapterDelta.thisChapterMainEvent / arc.happenedEvents) */
  mainEvent: string
  /** 章内段落 */
  sections: ChapterSection[]
  /** 本章新增 facts(写入 Continuity Lock facts-registry) */
  newFacts: string[]
  /** 本章新增 settings(写入 Continuity Lock settings-registry) */
  newSettings: Array<{ key: string; value: string }>
  /** Canon 必守清单(reviewer 用 — implementer 写章节时必须 check) */
  canonGuards: string[]
  /**
   * 本章必触发的 Canon 事件(从 Arc 大纲的「必触发 Canon 事件 C-X」清单提取)。
   * 即兴模式(BYPASS_PROMPT_A=false,skeleton + Prompt A 实时生成)下,全 35 章均已填
   * (防止必触发事件被漏写)。
   * Prompt A 注入为 {{arcSegmentCanonEvents}};Prompt E / Layer 3 据此核对漏触发。
   * (类型仍 optional:fullProse 直渲模式不经 Prompt A,允许为空。)
   */
  arcSegmentCanonEvents?: string[]
  /**
   * 完整叙事正文(直接渲染模式)。
   * 存在时 ChapterRenderer 优先渲染此字段,跳过 sections/slots。
   * 即兴模式仍用 sections/slots + Prompt A 扩写(此字段置空即恢复)。
   */
  fullProse?: string
  /** 章末可触发的元命令(c2 末 → 选派) */
  chapterEndAction?:
    | { type: 'choose-path'; options: string[] }
    | { type: 'next-chapter' }
    | { type: 'paywall'; tier: 'experience' | 'purchased' | 'monthly' }
}
