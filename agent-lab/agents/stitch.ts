/**
 * 档位1「裸拼」:把各专家片段按 beat 顺序直接拼接,段间空行分隔。
 * 过滤纯空白段。刻意不做任何过渡处理 —— 接缝税应在 eval 上真实暴露。
 */
export function concatStitch(segments: string[]): string {
  return segments.map((s) => s.trim()).filter((s) => s.length > 0).join('\n\n')
}
