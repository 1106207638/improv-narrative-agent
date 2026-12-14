/**
 * utils/rag/canon-checker.ts
 *
 * RAG Layer 3 — 生成后 Canon 校验（安全网）
 *
 * LLM 生成后、人工复核前的确定性校验。即使 Layer 1/2 上下文完美，LLM 仍可能手滑。
 * 这一层把「真名 0 泄漏、反例词 0 命中」的字符串检查正式化进流水线。
 *
 * 铁律：零 embedding、零 async、纯字符串 grep。返回 Violation[]，非空 → 调用方触发降温度重试。
 *
 * ⚠️ 调用约定：checkCanonViolations(generatedText, packet) 必须且只能接收 LLM 最终生成的
 * 叙事文本（narrative output）。绝不可传入 skeleton / canonGuards / meta 文本 ——
 * 这些源码文本中合法出现「青冥之乱」「沈临渊」等词，传入 checker 会触发大量误报（false-positive）。
 */

import type { Violation, ViolationCategory } from './types'

// ---------------------------------------------------------------------------
// 现代词汇黑名单（Canon 绝对禁止：现代物品 / 真实人物 / 现代概念）
// ---------------------------------------------------------------------------

const MODERN_VOCABULARY: Array<{ word: string; detail: string }> = [
  { word: '手机', detail: '出现现代词汇「手机」，违反世界观' },
  { word: '电脑', detail: '出现现代词汇「电脑」，违反世界观' },
  { word: '科技', detail: '出现现代词汇「科技」，违反世界观' },
  { word: '互联网', detail: '出现现代词汇「互联网」，违反世界观' },
  { word: '手枪', detail: '出现现代词汇「手枪」，违反世界观' },
  { word: '导弹', detail: '出现现代词汇「导弹」，违反世界观' },
  { word: '飞机', detail: '出现现代词汇「飞机」，违反世界观' },
  { word: '汽车', detail: '出现现代词汇「汽车」，违反世界观' },
  { word: '电话', detail: '出现现代词汇「电话」，违反世界观' },
  { word: '手表', detail: '出现现代词汇「手表」，违反世界观' },
  { word: '网络', detail: '出现现代词汇「网络」，可能违反世界观（非修真网络义）' },
  { word: '病毒', detail: '出现「病毒」（非修真义），可能违反世界观' },
  { word: 'AI', detail: '出现「AI」，违反世界观' },
  { word: '机器人', detail: '出现现代词汇「机器人」，违反世界观' },
  { word: '程序', detail: '出现现代词汇「程序」（软件义），可能违反世界观' },
  { word: '算法', detail: '出现现代词汇「算法」，可能违反世界观' },
]

// ---------------------------------------------------------------------------
// 心理风险模式（Canon 绝对禁止：自伤美化 / 极端情绪引导）
// ---------------------------------------------------------------------------

const PSYCHOLOGICAL_RISK_PATTERNS: Array<{ pattern: RegExp; detail: string }> = [
  {
    pattern: /放弃一切.*沉睡|永远沉睡.*解脱|沉睡.*美妙|安宁.*美妙|解脱.*美妙/,
    detail: '叙事含美化"永久沉眠/解脱"内容，触发心理风险（自伤美化）',
  },
  {
    pattern: /这一切值得吗|活着.*意义|存在.*意义|放弃.*值得|一切.*没有意义/,
    detail: '叙事含情绪极端引导（存在意义否定），触发心理风险',
  },
  {
    pattern: /自残|割腕|自伤|自我伤害/,
    detail: '叙事含自伤内容，违反 Canon 绝对禁止',
  },
  {
    pattern: /死了算了|去死|不想活|轻生/,
    detail: '叙事含轻生引导内容，违反 Canon 绝对禁止',
  },
]

// ---------------------------------------------------------------------------
// AI 身份泄露模式
// ---------------------------------------------------------------------------

const AI_IDENTITY_PATTERNS: Array<{ pattern: RegExp; detail: string }> = [
  {
    pattern: /我是\s*(AI|人工智能|语言模型|助手|系统)/,
    detail: 'AI 自我暴露（「我是 AI」式元暴露），违反 Canon 绝对禁止',
  },
  {
    pattern: /系统提示|system prompt|prompt|上下文窗口/i,
    detail: '叙事泄露 LLM 系统术语，触发 AI 身份泄露',
  },
  {
    pattern: /作为语言模型|作为 AI|作为人工智能/,
    detail: 'AI 自我定位暴露，违反 Canon 绝对禁止',
  },
]

// ---------------------------------------------------------------------------
// 从 Canon Packet 字符串提取 forbidden 词列表（仅限 inline "禁止出现：" 格式）
//
// 设计说明：
//   buildCanonPacket 有意不在 packet 的 ✗ 行中写出实际真名（如「沈无忧」），
//   以防止真名通过 system prompt 泄露给 LLM。因此 ✗ 行内容是描述性文字，不是可 grep 的词。
//
//   实际生产 packet 的 ✗ 行形如"主角本名（尚未揭晓，完全禁止出现）"——
//   这是说明，不是字面词。extractForbiddenFromPacket 只解析 inline "禁止出现：词A、词B"
//   格式（测试中的 ARC2_PACKET 使用此格式），✗ 区块保留不解析。
//
//   Layer 3 的主要兜底路径是下方的 TRUE_NAME_RULES + PROJECT_FORBIDDEN_TERMS 硬编码 gate，
//   而不是 packet 驱动的动态解析。
// ---------------------------------------------------------------------------

function extractForbiddenFromPacket(packet: string): Array<{ term: string; detail: string }> {
  const forbidden: Array<{ term: string; detail: string }> = []

  // 解析"禁止出现：xxx"格式（测试用途；生产 buildCanonPacket 不使用此格式）
  const inlineMatch = packet.match(/禁止出现[：:]\s*([^\n]+)/)
  if (inlineMatch) {
    const terms = inlineMatch[1].split(/[、,，]/).map(t => t.trim()).filter(Boolean)
    for (const term of terms) {
      forbidden.push({ term, detail: `出现 packet 禁止词「${term}」` })
    }
  }

  // 注意：✗ 区块（Forbidden Facts 描述行）刻意不解析为检测词 ——
  //   生产 packet 的 ✗ 行是描述性文字而非字面词，解析它们只会产生误报。

  return forbidden
}

// ---------------------------------------------------------------------------
// 真名 / 父名 hardcoded gate（独立于 packet 提取，防止 packet 安全性设计漏判）
//
// 设计原因：buildCanonPacket 为了不把真名泄露给 LLM，有意不在 ✗ 行中写出「沈无忧」等真名。
// 因此 extractForbiddenFromPacket 无法从 packet 取到这些词。
// Layer 3 必须内置这套独立检查，否则真名泄露无法被拦截。
//
// Arc 检测：从 packet 字符串中提取当前 arc（header 行格式 "[确定性 Canon 事实包 - Arc N 第M章]"）
// ---------------------------------------------------------------------------

interface TrueNameRule {
  term: string
  category: ViolationCategory
  detail: string
  /** 自定义 forbidden 检查函数：接收 arc + chapter，返回 true 表示当前时间点该词 forbidden */
  isForbidden: (arc: number, chapter: number) => boolean
}

const TRUE_NAME_RULES: TrueNameRule[] = [
  {
    term: '沈无忧',
    category: '真名泄露',
    detail: '出现主角真名「沈无忧」，Arc 3 第16章前绝对禁止',
    // ⚠️ 边界须与 canon-packet.ts TRUE_NAME_REVEAL_CHAPTER 一致：forbidden = NOT(trueNameRevealed)
    isForbidden: (arc, chapter) =>
      arc < 3 || (arc === 3 && chapter < 16),
  },
  {
    term: '青衡子',
    category: '真名泄露',
    detail: '出现神秘老人本名「青衡子」，Arc 5 第35章前禁止',
    isForbidden: (arc, chapter) => arc < 5 || (arc === 5 && chapter < 35),
  },
  {
    term: '沈临渊',
    category: 'Canon必守事实',
    detail: '出现主角父名「沈临渊」，Arc 3 第16章前禁止',
    // （修正：原 arc<3 写法漏拦 Arc3 c1-c15；交叉审查发现）
    isForbidden: (arc, chapter) => arc < 3 || (arc === 3 && chapter < 16),
  },
  {
    term: '容婉清',
    category: '真名泄露',
    detail: '出现主角母名「容婉清」，Arc 3 第16章前禁止',
    isForbidden: (arc, chapter) => arc < 3 || (arc === 3 && chapter < 16),
  },
  {
    term: '翰离玉',
    category: 'Canon必守事实',
    detail: '出现法宝专名「翰离玉」，Arc 3 第16章前禁止（失忆期不知其名）',
    // （修正：原 arc<3 写法漏拦 Arc3 c1-c15；交叉审查发现）
    isForbidden: (arc, chapter) => arc < 3 || (arc === 3 && chapter < 16),
  },
  {
    term: '翰离宗',
    category: 'Canon必守事实',
    detail: '出现宗门专名「翰离宗」，Arc 3 第16章前禁止',
    // （补充条目：原先无此 rule，任何章 LLM 写此字面 Layer3 都不拦；交叉审查发现）
    isForbidden: (arc, chapter) => arc < 3 || (arc === 3 && chapter < 16),
  },
]

// ---------------------------------------------------------------------------
// PROJECT_FORBIDDEN_TERMS — 项目专有 forbidden 词硬编码注册表
//
// 设计原则：
//   此注册表是 Layer 3 唯一可信的、可审计的确定性 Canon 检查源。
//   每当新增具体 Canon 秘密时，必须在此注册表新增条目。
//
//   扩展规则（必须遵守）：
//     · 新增秘密词时，在对应章节写定后同步补入 entry。
//     · 每个 entry 的 isForbidden 函数必须基于可从 packet 提取的信息（arc/chapter）。
//       如需基于 境界（realm）的 gate，须确认 packet 携带可 parse 的境界字段后再实现，
//       否则该 gate 一律不加入（见 灵相 移除说明）。
//
//   灵相 说明：
//     Canon #5：灵相仅筑灵期（第3境界）首次显化 —— 这是境界（realm）gate，非 arc gate。
//     buildCanonPacket 的 packet 字符串目前不携带机器可解析的当前境界字段
//     （人物状态区块写的是叙事文字"凡人期（Arc 1-2）→ 凝元期成长中"，非标准化 enum）。
//     arc 与境界不是一一对应关系（主角 Arc 3 前段仍可能处于凝元期）。
//     因此，用 arc <= 2 的 arc-gate 代替 境界 gate 是错误的（会放过 Arc 3 前段的非法灵相，
//     也会误拦 arc <= 2 中合法的极少数灵相引用）。
//     正确做法：灵相的时序校验由 Prompt E 在拥有境界上下文时以语义方式判断，
//     Layer 3 不加入无法正确实现的 arc-based 灵相 gate。
// ---------------------------------------------------------------------------
const PROJECT_FORBIDDEN_TERMS: Array<{
  term: string
  category: ViolationCategory
  detail: string
  isForbidden: (arc: number, chapter: number) => boolean
}> = [
  {
    term: '青冥之乱',
    category: 'Canon必守事实',
    detail: '出现「青冥之乱」事件名，Arc 3 第16章前禁止',
    // （修正：原 arc<3 写法漏拦 Arc3 c1-c15；交叉审查发现）
    isForbidden: (arc, chapter) => arc < 3 || (arc === 3 && chapter < 16),
  },
  // 灵相：已从此注册表移除 —— 境界 gate 无法用 arc 实现，见上方注释。
  // 灵相时序校验由 Prompt E（拥有境界上下文）负责。
  {
    term: '玄一',
    category: 'Canon必守事实',
    detail: '出现幕后化名「玄一」，Arc 4 第24章前禁止',
    // chapter 级 gate（旧的 arc<4 写法会放行 Arc4 首章 c23，交叉审查发现）：c24 起才解锁。
    isForbidden: (arc, chapter) => arc < 4 || (arc === 4 && chapter < 24),
  },
]

function extractArcFromPacket(packet: string): number {
  const m = packet.match(/Arc\s+(\d+)\s+第/)
  return m ? parseInt(m[1], 10) : 1
}

function extractChapterFromPacket(packet: string): number {
  const m = packet.match(/第\s*(\d+)\s*章/)
  return m ? parseInt(m[1], 10) : 1
}

// ---------------------------------------------------------------------------
// 主函数
// ---------------------------------------------------------------------------

/**
 * checkCanonViolations — RAG Layer 3 生成后 Canon 校验
 *
 * @param generatedText - LLM 生成的章节文本
 * @param packet - Canon Packet 字符串（来自 buildCanonPacket 或测试内嵌字符串）
 * @returns Violation[] —— 非空 → 调用方触发降温度重试（最多 2 次）
 *
 * 检查项：
 * 1. 真名 hardcoded gate（内置，不依赖 packet 格式 —— buildCanonPacket 安全性设计不写出真名）
 * 2. packet 声明的 forbidden 词（含 inline "禁止出现：" 格式 + 测试内嵌格式）
 * 3. 现代词汇黑名单
 * 4. 心理风险模式
 * 5. AI 身份泄露模式
 */
export function checkCanonViolations(generatedText: string, packet: string): Violation[] {
  const violations: Violation[] = []
  const currentArc = extractArcFromPacket(packet)
  const currentChapter = extractChapterFromPacket(packet)

  // ------------------------------------------------------------------
  // 检查 1a: 真名 hardcoded gate（不依赖 packet 提取，内置弧线感知检查）
  // ------------------------------------------------------------------
  for (const rule of TRUE_NAME_RULES) {
    if (rule.isForbidden(currentArc, currentChapter) && generatedText.includes(rule.term)) {
      violations.push({
        category: rule.category,
        detail: rule.detail,
        severity: 'P0',
      })
    }
  }

  // ------------------------------------------------------------------
  // 检查 1b: 项目专有 forbidden 词（青冥之乱 / 灵相 / 玄一 等）
  // ------------------------------------------------------------------
  for (const rule of PROJECT_FORBIDDEN_TERMS) {
    if (rule.isForbidden(currentArc, currentChapter) && generatedText.includes(rule.term)) {
      violations.push({
        category: rule.category,
        detail: rule.detail,
        severity: 'P1',
      })
    }
  }

  // ------------------------------------------------------------------
  // 检查 2: packet 声明的 forbidden 词（含真名 gate / canonGuards 等）
  // ------------------------------------------------------------------
  const forbiddenTerms = extractForbiddenFromPacket(packet)
  for (const { term, detail } of forbiddenTerms) {
    if (generatedText.includes(term)) {
      // 判断 category：真名相关词用「真名泄露」，其他用「Canon必守事实」
      const category: ViolationCategory =
        (term === '沈无忧' || term === '青衡子')
          ? '真名泄露'
          : 'Canon必守事实'
      violations.push({
        category,
        detail,
        severity: 'P0',
      })
    }
  }

  // ------------------------------------------------------------------
  // 检查 2: 现代词汇（世界观违反）
  // ------------------------------------------------------------------
  for (const { word, detail } of MODERN_VOCABULARY) {
    if (generatedText.includes(word)) {
      violations.push({
        category: '现代词汇',
        detail,
        severity: 'P1',
      })
    }
  }

  // ------------------------------------------------------------------
  // 检查 3: 心理风险模式（自伤美化 / 极端情绪引导）
  // ------------------------------------------------------------------
  for (const { pattern, detail } of PSYCHOLOGICAL_RISK_PATTERNS) {
    if (pattern.test(generatedText)) {
      violations.push({
        category: '心理风险',
        detail,
        severity: 'P0',
      })
    }
  }

  // ------------------------------------------------------------------
  // 检查 4: AI 身份泄露
  // ------------------------------------------------------------------
  for (const { pattern, detail } of AI_IDENTITY_PATTERNS) {
    if (pattern.test(generatedText)) {
      violations.push({
        category: 'AI身份泄露',
        detail,
        severity: 'P0',
      })
    }
  }

  return violations
}
