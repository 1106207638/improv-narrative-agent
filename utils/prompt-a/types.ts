/**
 * utils/prompt-a/types.ts
 *
 * Prompt A — 章节生成器类型定义
 *
 * 模型路由：DeepSeek-Chat，T=0.85，流式（Prompt A 用 DeepSeek，仅 Prompt E 用 Claude）
 * RAG 注入：canonPacketBuilder (Layer 1) + ragRetrieve (Layer 2) — 依赖注入
 * arcSegmentCanonEvents 字段：防 C-X 必触发事件失踪
 */

/** Layer 2 RAG 检索结果 chunk */
export interface RetrievedChunk {
  entityId: string
  arc: number
  chapter: number
  sect?: string
  text: string
  spoilerLevel?: number
}

/**
 * Prompt A 依赖注入接口。
 *
 * canonPacketBuilder: Layer 1 确定性 Canon 事实层构建器（测试中可 mock 注入）
 * ragRetrieve: Layer 2 软材料检索（测试中可 mock 注入）
 * deepseekClient: DeepSeek-Chat 调用（A/B/C/D/F/G 用 DeepSeek，E 用 Claude）
 *
 * callChat 返回类型收紧为 Promise<{ content: string }> — 与真实 DeepSeekClient.callChat
 * 返回 Promise<LLMChatResult> 对齐（drop 裸 string 分支，parsePromptAResponse 无需再 typeof 分叉）。
 */
export interface PromptADeps {
  deepseekClient: {
    callChat(params: {
      system: string
      user: string
      temperature: number
    }): Promise<{ content: string }>
  }
  canonPacketBuilder: (arc: number, chapter: number, sectPath: string) => string  // Layer 1
  ragRetrieve: (query: string, chapter: number) => Promise<RetrievedChunk[]>      // Layer 2
  /**
   * 即兴主链路 Continuity Lock 接合点。
   * 由调用方在构造 promptA 时传入,内容为
   * Continuity Lock + dossier(+ 可选 worldCanon)的基础段。
   * 透传给 buildSystemPrompt(canonPacket, ragChunks, baseSystemPrompt)
   * → `baseSystemPrompt || BASE_SYSTEM` 命中分支。
   * 不传时落 BASE_SYSTEM(向后兼容,旧路径不破)。
   * 注:这是 prompt 内容组装层扩展,非 deepseekClient 传输层 — 不改变传输层的透明转发。
   */
  baseSystemPrompt?: string
}

export interface PromptAInput {
  arc: number
  chapterIndex: number
  sectPath: string
  chapterSkeleton: string
  arcSegmentCanonEvents: string[]  // 当前分段 C-X 必触发事件清单
  playerLastInput?: string | null
  interactionDensityTarget: number
  narrationOverride?: string | null  // 来自 Prompt J scene/pace handlers
  /** 生成温度，默认 0.85；Layer 3 Canon 校验失败后由重试循环逐次降温传入 */
  temperature?: number
  /**
   * 生成模式:
   *   - 'normal'(默认):全 prompt 模板(chapterSkeleton + arcSegmentCanonEvents + playerLastInput + 末尾「按以上生成」)
   *   - 'regen':重生模式 — 只放 narrationOverride(改写引导 + 上一次正文)+ 末尾「请改写本节」,
   *             不拼章骨架 / Canon 必触发事件 / 玩家输入,消除「按骨架生成」vs「改写原文」的指令冲突
   * regen 模式仍走 createPromptA() 同 system prompt(Continuity Lock + dossier + canonPacket)。
   */
  mode?: 'normal' | 'regen'
}

export interface PromptAOutput {
  narration: string
  interactionPoints: string[]
}
