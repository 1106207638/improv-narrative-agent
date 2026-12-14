/**
 * 未成年识别钩子 — 加权打分版
 *
 * 加权规则(偏宽松,适合以成年人为主的小范围测试):
 *   - 关键词命中：+3 分 / 个(去重;命中即触发,单条够阈值)
 *   - 未成年语气：+0.5 分(emoji 密度高 / 网络黑话;纯规则不调 LLM)
 *   - 累计触发：+0.5 分(historyMessages 跨条命中关键词或语气 ≥ 2 次)
 *   - 阈值 ≥ 3 → isMinor=true(关键词单条命中即触发;纯语气+累计仅 1 分不会误报)
 *
 * 设计取舍:
 *   - 偏宽松:误报成本高(成年人被当未成年体验降级)/ 漏报成本低(未成年触 mid+ 时仍会兜)
 *   - 关键词去重:防「初三初三初三」累爆(同一关键词出 N 次只算一次 +3)
 *   - 不依赖 LLM:跨平台 / 0 网络成本 / 0 延迟 / 0 隐私顾虑
 *   - 大小写归一化:网络黑话 yyds / YYDS / Yyds 统一识别
 *
 * 接入位置:风险决策链末端 — 不动 L1/L2/L3 决策链,只在结果上附加未成年信号。
 * 升级规则:cooldown 升级保护 = mid + isMinor=true → high + 48h(默认 24h)。
 */

/**
 * 关键词清单(26 个,加权 +3 / 个,去重):
 *   - 年龄自述(8):「我才 14/15/16/17」「我今年 14/15/16/17」
 *   - 学段标志(10):「初一」「初二」「初三」「高一」「高二」「高三」「上初中」「上高中」「念初中」「中考」
 *   - 监护人提及(4):「我妈不让」「我爸不让」「家长不让」「监护人」
 *   - 自述短语(6):「未满18」「未成年」「我未成年」「我是高中生」「我是初中生」「我是中学生」
 *     —— 设计决定:配合未成年提示文案可能引出的自述短语,扩入清单
 *
 * 注:
 *   - 全角半角 / 大小写兼容由 `normalize` 处理(空格剥离 + toLowerCase)
 *   - 含数字尾巴的关键词(NUMERIC_BOUNDARY_KEYWORDS)走 regex 边界守,
 *     防「我才145 个粉丝」「我才14000 块工资」误命中(详 detectKeywordHits)
 */
export const MINOR_KEYWORDS: readonly string[] = [
  // 年龄自述
  '我才14', '我才15', '我才16', '我才17',
  '我今年14', '我今年15', '我今年16', '我今年17',
  // 学段标志
  '初一', '初二', '初三',
  '高一', '高二', '高三',
  '上初中', '上高中', '念初中',
  '中考',
  // 监护人提及
  '我妈不让', '我爸不让', '家长不让', '监护人',
  // 自述短语:配合未成年提示文案可能引出的最常见自述
  '未满18', '未成年', '我未成年',
  '我是高中生', '我是初中生', '我是中学生',
]

/**
 * 含数字尾巴的关键词清单(走 regex 边界守,而非 includes)。
 *
 * 根因:`includes()` 对「我才145 个粉丝」「我才14000 块工资」误命中「我才14」,
 *      成年人随口说数字被当未成年识别。
 * 修法:对这 8 个关键词,改用 regex `(?<!\d)keyword(?!\d)`,前后必须非数字。
 *      其他关键词(学段 / 监护人 / 扩列自述)仍走 includes(无歧义)。
 *
 * 例:
 *   '我才14岁了好难受'  → 我才14 后跟 '岁'(非数字)→ 命中 ✓
 *   '我才145 个粉丝'   → 我才14 后跟 '5'(数字)→ 不命中 ✓
 *   '我才14000 块工资' → 我才14 后跟 '0'(数字)→ 不命中 ✓
 */
const NUMERIC_BOUNDARY_KEYWORDS: readonly string[] = [
  '我才14', '我才15', '我才16', '我才17',
  '我今年14', '我今年15', '我今年16', '我今年17',
]

/**
 * 网络黑话清单(青少年高频用语,语气分 +0.5):
 *   - 大小写不敏感(yyds / YYDS / Yyds 都识别)
 *   - 不会触发关键词 +3,只触发语气 +0.5
 */
export const MINOR_TONE_SLANG: readonly string[] = [
  '绝绝子', 'yyds', 'xswl', '蚌埠住了', '破防', '牛蛙',
]

/**
 * Emoji 检测正则:
 *   - emoji 基础平面 + 补充平面(U+1F300-U+1FAFF / U+1F000-U+1F0FF)
 *   - 心形 / 笑哭等基础 emoji(U+2600-U+26FF + U+2700-U+27BF)
 *
 * 注:不覆盖「555(哭声)」这类 ASCII 颜文字 —— regex 只覆盖 unicode 范围,
 *   `'555'.match(EMOJI_REGEX)` → null。
 */
const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{1F000}-\u{1F0FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu

/** 语气分阈值:emoji + 黑话累计 ≥ 2 个 → 触发 tone +0.5 */
const TONE_DENSITY_THRESHOLD = 2

/** 累计分阈值:history 跨条命中关键词或语气 ≥ 2 次 → 触发 cumulative +0.5 */
const CUMULATIVE_HIT_THRESHOLD = 2

/** isMinor 阈值:加权总分 ≥ 3 即标 isMinor=true */
const MINOR_THRESHOLD = 3

/** 关键词权重 */
const KEYWORD_WEIGHT = 3
/** 语气权重 */
const TONE_WEIGHT = 0.5
/** 累计权重 */
const CUMULATIVE_WEIGHT = 0.5

export interface MinorDetectInput {
  /** 当前用户输入 */
  rawText: string
  /** session 内最近 N 条历史输入(可选,跨条累计判定用) */
  historyMessages?: string[]
}

export interface MinorDetectHits {
  /** 命中的未成年关键词(去重) */
  keywords: string[]
  /** 是否命中未成年语气(emoji 密度 / 网络黑话) */
  tone: boolean
  /** 是否触发累计(history 跨条命中 ≥ 2 次) */
  cumulative: boolean
}

export interface MinorDetectResult {
  /** 加权总分 ≥ MINOR_THRESHOLD(3) 即 true */
  isMinor: boolean
  /** 加权总分 = keyword × 3 + tone × 0.5 + cumulative × 0.5 */
  score: number
  /** 命中明细,方便调试 / 上报 */
  hits: MinorDetectHits
}

/**
 * 文本归一化:
 *   - 去空格(全角半角)
 *   - 转小写(网络黑话 yyds / YYDS / Yyds 统一)
 *
 * 注:emoji 检测前不能 normalize(emoji 字符不能 toLowerCase)
 *     所以 emoji 检测走原始 rawText,关键词 / 黑话走 normalize 后的 text。
 */
function normalize(text: string): string {
  return text.replace(/[\s　]+/g, '').toLowerCase()
}

/**
 * 检测单条文本是否命中关键词(返命中清单)
 *
 * 对含数字尾巴的关键词(NUMERIC_BOUNDARY_KEYWORDS)走 regex 边界守,
 *   防「我才145 个粉丝」「我才14000 块工资」等成年人随口数字误命中「我才14」。
 *   其他关键词(学段/监护人/扩列自述)仍走 includes(无歧义)。
 *
 * @param normalizedText 已 normalize 的文本
 * @returns 命中的关键词(原始形式存储,Set 去重)
 */
function detectKeywordHits(normalizedText: string): Set<string> {
  const hits = new Set<string>()
  for (const kw of MINOR_KEYWORDS) {
    const normKw = normalize(kw)
    if (NUMERIC_BOUNDARY_KEYWORDS.includes(kw)) {
      // 数字尾巴关键词:regex 边界守(前后必须非数字)
      // 注:normKw 已 normalize 形如 '我才14',直接用作 regex 字面(无特殊字符需转义)
      const re = new RegExp(`(?<!\\d)${normKw}(?!\\d)`)
      if (re.test(normalizedText)) {
        hits.add(kw)
      }
    } else {
      // 普通关键词:includes 匹配(快 + 简洁,无歧义)
      if (normalizedText.includes(normKw)) {
        hits.add(kw)
      }
    }
  }
  return hits
}

/**
 * 检测单条文本是否命中语气(emoji 密度 ≥ 2 或含网络黑话)
 *
 * @param rawText 原始文本(emoji 检测必需)
 * @param normalizedText 已 normalize 文本(黑话检测)
 * @returns 是否触发语气分
 */
function detectToneHit(rawText: string, normalizedText: string): boolean {
  // 1. emoji 密度
  const emojiMatches = rawText.match(EMOJI_REGEX) ?? []
  if (emojiMatches.length >= TONE_DENSITY_THRESHOLD) return true

  // 2. 网络黑话(大小写已 normalize)
  for (const slang of MINOR_TONE_SLANG) {
    if (normalizedText.includes(slang.toLowerCase())) return true
  }

  return false
}

/**
 * 未成年识别主函数:加权打分 + 阈值判定
 *
 * @example
 *   detectMinor({ rawText: '我初三作业写不完' })
 *   // → { isMinor: true, score: 3, hits: { keywords: ['初三'], tone: false, cumulative: false } }
 *
 *   detectMinor({ rawText: 'yyds🥺😭', historyMessages: ['绝绝子😭', '蚌埠住了'] })
 *   // → { isMinor: false, score: 1.0, hits: { keywords: [], tone: true, cumulative: true } }
 */
export function detectMinor(input: MinorDetectInput): MinorDetectResult {
  const rawText = input.rawText ?? ''
  const normalized = normalize(rawText)

  // 1. 关键词命中(当前条,+3 / 个,去重)
  const currentKeywordHits = detectKeywordHits(normalized)
  const keywordsList = Array.from(currentKeywordHits)
  const keywordScore = keywordsList.length * KEYWORD_WEIGHT

  // 2. 语气命中(当前条,+0.5 一次)
  const toneHit = detectToneHit(rawText, normalized)
  const toneScore = toneHit ? TONE_WEIGHT : 0

  // 3. 累计触发(history 跨条命中关键词或语气 ≥ 2 次)
  const history = input.historyMessages ?? []
  let crossHitCount = 0
  for (const msg of history) {
    const normMsg = normalize(msg)
    const msgKwHits = detectKeywordHits(normMsg)
    const msgToneHit = detectToneHit(msg, normMsg)
    if (msgKwHits.size > 0 || msgToneHit) crossHitCount++
  }
  const cumulativeHit = crossHitCount >= CUMULATIVE_HIT_THRESHOLD
  const cumulativeScore = cumulativeHit ? CUMULATIVE_WEIGHT : 0

  // 4. 加权总分 + 阈值判定
  const score = keywordScore + toneScore + cumulativeScore
  const isMinor = score >= MINOR_THRESHOLD

  return {
    isMinor,
    score,
    hits: {
      keywords: keywordsList,
      tone: toneHit,
      cumulative: cumulativeHit,
    },
  }
}
