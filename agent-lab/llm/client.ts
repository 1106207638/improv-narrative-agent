/**
 * agent-lab LLM 客户端 —— LLMClient 接口 + DeepSeek 实现。
 * 用 Node 18+ 内置 globalThis.fetch,不引第三方 HTTP 库。
 * 模型可换:后续可加 ClaudeClient / 本地模型实现,拿同一套 eval 跑对比。
 */

export interface ToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  /** assistant 携带 tool_calls 时使用 */
  toolCalls?: ToolCall[]
  /** role='tool' 时对应的 tool_call_id */
  toolCallId?: string
}

export interface ChatOptions {
  temperature?: number
  model?: string
  maxTokens?: number
  tools?: ToolDef[]
  toolChoice?: 'auto' | 'none' | 'required'
}

export interface ChatUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface ChatResult {
  content: string
  usage?: ChatUsage
  toolCalls?: ToolCall[]
  finishReason?: string
}

export interface LLMClient {
  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<ChatResult>
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1/chat/completions'
/** 生成端默认模型(deepseek-chat 别名将弃用,迁显式 v4 命名) */
const DEFAULT_MODEL = 'deepseek-v4-flash'
/** judge 端独立模型:不同模型 → 减轻「自己判自己」的自评偏袒(L2-a) */
export const MODEL_JUDGE = 'deepseek-v4-pro'

export interface DeepSeekClientConfig {
  apiKey: string
  baseUrl?: string
  model?: string
}

export class DeepSeekClient implements LLMClient {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly defaultModel: string

  constructor(config: DeepSeekClientConfig) {
    if (!config.apiKey) {
      throw new Error('DeepSeekClient: apiKey 必填(设置环境变量 DEEPSEEK_API_KEY)')
    }
    this.apiKey = config.apiKey
    this.baseUrl = config.baseUrl ?? DEFAULT_BASE_URL
    this.defaultModel = config.model ?? DEFAULT_MODEL
  }

  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
    const apiMessages = messages.map((m) => {
      if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
      if (m.role === 'assistant' && m.toolCalls?.length)
        return { role: 'assistant', content: m.content, tool_calls: m.toolCalls }
      return { role: m.role, content: m.content }
    })
    const body: Record<string, unknown> = {
      model: opts.model ?? this.defaultModel,
      messages: apiMessages,
      temperature: opts.temperature ?? 0.85,
      ...(opts.maxTokens != null ? { max_tokens: opts.maxTokens } : {}),
      ...(opts.tools?.length ? { tools: opts.tools, tool_choice: opts.toolChoice ?? 'auto' } : {}),
    }
    const resp = await fetch(this.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    })
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '')
      throw new Error(`DeepSeek 调用失败 status=${resp.status} ${detail}`.trim())
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string; tool_calls?: ToolCall[] }; finish_reason?: string }>
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
    }
    const choice = data.choices?.[0]
    const u = data.usage
    const usage: ChatUsage | undefined = u
      ? {
          promptTokens: u.prompt_tokens ?? 0,
          completionTokens: u.completion_tokens ?? 0,
          totalTokens: u.total_tokens ?? 0,
        }
      : undefined
    return {
      content: choice?.message?.content ?? '',
      toolCalls: choice?.message?.tool_calls,
      finishReason: choice?.finish_reason,
      usage,
    }
  }
}

/**
 * 宽松 JSON 解析:LLM 常把 JSON 裹进 ```json fence 或前后加自然语言。
 * 策略:① 直接 JSON.parse;② 剥 markdown fence 再 parse;
 *       ③ 用括号匹配抠出首个完整 {…} 或 […] 再 parse;全失败抛错(含原文片段)。
 */
export function parseLenient<T = unknown>(raw: string): T {
  const text = raw.trim()
  // ① 直接
  try {
    return JSON.parse(text) as T
  } catch {
    /* fallthrough */
  }
  // ② 剥 fence
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) {
    try {
      return JSON.parse(fence[1].trim()) as T
    } catch {
      /* fallthrough */
    }
  }
  // ③ 抠 JSON 对象/数组(括号配平):扫全部 { / [ 起点、按位升序各配平,取首个可 parse 者
  //    (避免靠前的括号子串不可解析[如 [短语] 或 {坏对象}]时,漏掉其后合法 JSON)
  for (const cand of extractJsonCandidates(text)) {
    try {
      return JSON.parse(cand) as T
    } catch {
      /* 试下一个候选 */
    }
  }
  const snippet = text.length > 120 ? `${text.slice(0, 120)}…` : text
  throw new Error(`parseLenient 无法从 LLM 输出解析 JSON:${snippet}`)
}

/**
 * 从文本里抠出候选 JSON 子串:扫描所有 `{` / `[` 起点,各做一次括号配平,按起点升序返回
 * (忽略字符串内的括号)。调用方按序尝试 JSON.parse、取首个成功者 —— 这样当靠前的括号
 * 子串不是合法 JSON(如 `[短语]` 或 `{坏对象}`)时,不会漏掉其后合法的 JSON。
 */
function extractJsonCandidates(text: string): string[] {
  const starts: number[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '{' || ch === '[') starts.push(i)
  }
  const out: string[] = []
  for (const start of starts) {
    const sub = balanceFrom(text, start)
    if (sub != null) out.push(sub)
  }
  return out
}

/** 从指定起点(`{` 或 `[`)做括号配平,返回配平的子串;未配平返回 null。 */
function balanceFrom(text: string, start: number): string | null {
  const open = text[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inStr = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}
