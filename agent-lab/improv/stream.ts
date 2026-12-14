/**
 * agent-lab/improv/stream.ts
 *
 * 逐字流式重放:把一段已生成的文本按字符逐一 yield,模拟 streaming 效果。
 */

export async function* streamReplay(
  text: string,
  opts: { charDelayMs?: number } = {},
): AsyncGenerator<string> {
  const delay = opts.charDelayMs ?? 20
  for (const ch of text) {
    yield ch
    if (delay > 0) await new Promise((r) => setTimeout(r, delay))
  }
}
