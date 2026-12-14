import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { DeepSeekClient, parseLenient, type LLMClient, type ChatMessage, type ToolDef } from '../client'

describe('parseLenient', () => {
  it('解析纯 JSON', () => {
    expect(parseLenient<{ a: number }>('{"a":1}')).toEqual({ a: 1 })
  })
  it('剥离 ```json fence', () => {
    const raw = '```json\n{"beats":["x","y"]}\n```'
    expect(parseLenient<{ beats: string[] }>(raw)).toEqual({ beats: ['x', 'y'] })
  })
  it('剥离裸 ``` fence', () => {
    expect(parseLenient<{ ok: boolean }>('```\n{"ok":true}\n```')).toEqual({ ok: true })
  })
  it('从前后有杂言的输出里抠出首个 JSON 对象', () => {
    const raw = '好的,这是结果:\n{"score":4,"reason":"不错"}\n希望有帮助'
    expect(parseLenient<{ score: number; reason: string }>(raw)).toEqual({ score: 4, reason: '不错' })
  })
  it('抠出 JSON 数组', () => {
    expect(parseLenient<number[]>('前言 [1,2,3] 后语')).toEqual([1, 2, 3])
  })
  it('前置方括号短语不挡后面合法对象(对 { 与 [ 两个起点各试一次,取首个可 parse 者)', () => {
    // 退化案例:最早的 [path] 配平后 JSON.parse 失败,不应漏掉后面合法的 {…}
    expect(parseLenient<{ sel: string }>('choose [path] => {"sel":"a"}')).toEqual({ sel: 'a' })
  })
  it('同类型括号:首个 {…} 不可解析时不漏掉其后合法 {…}(扫全部起点)', () => {
    // 首个 {bad oops} 配平后 parse 失败,应继续试后面的 {"ok":true} 而非直接抛错
    expect(parseLenient<{ ok: boolean }>('{bad oops} 再看 {"ok":true}')).toEqual({ ok: true })
  })
  it('完全无法解析时抛 Error(含原文片段便于诊断)', () => {
    expect(() => parseLenient('这里根本没有 JSON')).toThrow(/无法.*解析|parse/i)
  })
})

describe('DeepSeekClient.chat', () => {
  let fetchSpy: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function okResponse(content: string) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
      }),
    }
  }

  it('POST 到 DeepSeek endpoint,带 Authorization + 正确 body,返回 content+usage', async () => {
    fetchSpy.mockResolvedValue(okResponse('生成的正文'))
    const client: LLMClient = new DeepSeekClient({ apiKey: 'sk-test' })
    const messages: ChatMessage[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ]
    const res = await client.chat(messages, { temperature: 0.7 })

    expect(res.content).toBe('生成的正文')
    expect(res.usage).toEqual({ promptTokens: 10, completionTokens: 20, totalTokens: 30 })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toContain('api.deepseek.com')
    expect(init.method).toBe('POST')
    expect(init.headers['Authorization']).toBe('Bearer sk-test')
    expect(init.headers['Content-Type']).toBe('application/json')
    const body = JSON.parse(init.body)
    expect(body.model).toBe('deepseek-v4-flash')
    expect(body.temperature).toBe(0.7)
    expect(body.messages).toEqual(messages)
  })

  it('opts.model / baseUrl 覆盖默认', async () => {
    fetchSpy.mockResolvedValue(okResponse('x'))
    const client = new DeepSeekClient({ apiKey: 'sk-test', baseUrl: 'https://custom/v1/chat/completions', model: 'deepseek-reasoner' })
    await client.chat([{ role: 'user', content: 'hi' }])
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('https://custom/v1/chat/completions')
    expect(JSON.parse(init.body).model).toBe('deepseek-reasoner')
  })

  it('非 2xx 抛错(含 status,不静默返回空)', async () => {
    fetchSpy.mockResolvedValue({ ok: false, status: 429, text: async () => 'rate limited' })
    const client = new DeepSeekClient({ apiKey: 'sk-test' })
    await expect(client.chat([{ role: 'user', content: 'hi' }])).rejects.toThrow(/429/)
  })

  it('构造时缺 apiKey 抛错', () => {
    expect(() => new DeepSeekClient({ apiKey: '' })).toThrow(/apiKey|DEEPSEEK_API_KEY/i)
  })

  it('DeepSeek 返回不含 usage 时 res.usage 为 undefined', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '正文' } }] }), // 无 usage 字段
    })
    const client = new DeepSeekClient({ apiKey: 'sk-test' })
    const res = await client.chat([{ role: 'user', content: 'hi' }])
    expect(res.content).toBe('正文')
    expect(res.usage).toBeUndefined()
  })

  it('opts.model 覆盖构造级 model', async () => {
    fetchSpy.mockResolvedValue(okResponse('x'))
    const client = new DeepSeekClient({ apiKey: 'sk-test', model: 'deepseek-chat' })
    await client.chat([{ role: 'user', content: 'hi' }], { model: 'deepseek-reasoner' })
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body).model).toBe('deepseek-reasoner')
  })
})

const WEATHER_TOOL: ToolDef = {
  type: 'function',
  function: { name: 'get_x', description: 'd', parameters: { type: 'object', properties: {} } },
}
function mockFetch(payload: unknown) {
  return vi.fn(async () => ({ ok: true, json: async () => payload, text: async () => '' }) as any)
}

describe('DeepSeekClient tool use', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('传 tools 时 body 携带 tools + tool_choice,且解析 tool_calls + finishReason', async () => {
    const fetchSpy = mockFetch({
      choices: [{ message: { content: '', tool_calls: [
        { id: 'call_1', type: 'function', function: { name: 'get_x', arguments: '{"a":1}' } },
      ] }, finish_reason: 'tool_calls' }],
    })
    vi.stubGlobal('fetch', fetchSpy)
    const c = new DeepSeekClient({ apiKey: 'k' })
    const res = await c.chat([{ role: 'user', content: 'hi' }], { tools: [WEATHER_TOOL], toolChoice: 'auto' })
    const body = JSON.parse(((fetchSpy.mock.calls[0] as any[])[1] as any).body)
    expect(body.tools).toHaveLength(1)
    expect(body.tools[0].function.name).toBe('get_x')
    expect(body.tool_choice).toBe('auto')
    expect(res.finishReason).toBe('tool_calls')
    expect(res.toolCalls?.[0]).toMatchObject({ id: 'call_1', function: { name: 'get_x', arguments: '{"a":1}' } })
  })

  it('不传 tools 时 body 无 tools 字段(向后兼容)', async () => {
    const fetchSpy = mockFetch({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] })
    vi.stubGlobal('fetch', fetchSpy)
    const c = new DeepSeekClient({ apiKey: 'k' })
    const res = await c.chat([{ role: 'user', content: 'hi' }])
    const body = JSON.parse(((fetchSpy.mock.calls[0] as any[])[1] as any).body)
    expect('tools' in body).toBe(false)
    expect(res.content).toBe('ok')
  })

  it('序列化 assistant.toolCalls 与 tool role 消息(回传格式)', async () => {
    const fetchSpy = mockFetch({ choices: [{ message: { content: 'done' }, finish_reason: 'stop' }] })
    vi.stubGlobal('fetch', fetchSpy)
    const c = new DeepSeekClient({ apiKey: 'k' })
    await c.chat([
      { role: 'assistant', content: '', toolCalls: [{ id: 'call_1', type: 'function', function: { name: 'get_x', arguments: '{}' } }] },
      { role: 'tool', content: '24', toolCallId: 'call_1' },
    ])
    const body = JSON.parse(((fetchSpy.mock.calls[0] as any[])[1] as any).body)
    expect(body.messages[0].tool_calls[0].id).toBe('call_1')
    expect(body.messages[1]).toMatchObject({ role: 'tool', tool_call_id: 'call_1', content: '24' })
  })
})
