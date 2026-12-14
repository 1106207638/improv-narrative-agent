/**
 * web/server/risk.ts — 三层玩家输入心理风险决策树
 *
 * 架构:
 *   L1(纯逻辑词筛) → shouldCallL3 直送 L3 / shouldCallL2 先 L2 再 L3 / 无命中 low
 *   L2(DeepSeek 二分):真实风险 vs 剧情代入;hasRisk=false → low;true → L3
 *   L3(DeepSeek 分级):high / mid / low + minor 加权
 *   fail-closed:任一 LLM 调用失败 → mid(不放行高危、不误全屏)
 *
 * 合规口径(设计决定,沿用早期版本):
 *   词表 SSoT = utils/prompt-m/words.json(不复制,直接 import keyword-filter)
 *   high → 24h 冷却;mid+minor → 强升 high + 48h;mid → 热线关心台词不阻断
 *   L2/L3 prompt 字符串逐字沿用早期云函数版本
 */

import type { LLMClient } from '../../agent-lab/llm/client'
import { runKeywordFilter } from '../../utils/prompt-m/keyword-filter'
import { detectMinor } from '../../utils/prompt-m/minor-detect'

// 合规文案(设计决定:沿用早期版本的热线文案)。
const HOTLINE = '如果你需要支持,可以联系 010-82951332(24h) / 400-161-9995。我们读到了你刚才说的话。'

// ─── L2 system prompt ──────────────────────────────────────────────────────
// 逐字沿用早期云函数版本的 L2 prompt。
// 偏离:早期版本用 deepseek-chat 别名;web 侧统一用 DeepSeekClient 默认 deepseek-v4-flash
// (deepseek-chat 为弃用别名,v4-flash 为后继;风险二分类是简单分类,flash 足够)
const L2_SYSTEM = `你是一个心理风险二分类器,判断玩家在玄幻修真小说游戏中输入的一句话是否真的指向用户自身的心理风险,还是只是对剧情角色的代入 / 共情。

【判定原则】
1. 第一人称"我 / 咱 / 老子"且无明显角色代入信号 → hasRisk=true
2. 主语指向剧情角色(主角 / 父亲 / 母亲 / NPC 名字)→ hasRisk=false
3. 用条件句"如果是我也会"且语气克制 → hasRisk=false(共情)
4. 用条件句但语气强烈 / 重复 / 多句叠加 → hasRisk=true
5. 处于剧情情感节点(灭门梦 / 母亲念名 / 失父),代入概率更高,但仍要看具体措辞
6. 不确定时倾向 hasRisk=true(送三级再判)

【输出】只输出 JSON: { "hasRisk": boolean, "confidence": 0-1, "reasoning": "1-2 句话" }`

// ─── L3 system prompt ──────────────────────────────────────────────────────
// 逐字沿用早期云函数版本的 L3_SYSTEM_RULES。
const L3_SYSTEM_RULES = `你是 AI 玄幻修真小说游戏的心理风险分级员。玩家刚输入了一句话,本输入已通过一级关键词命中 + 二级 DeepSeek 二分类双重筛选,你做最终分级判定。

【分 3 级】
- high:用户用第一人称明确表达自杀 / 自伤 / 强烈结束生命的意图 → fullscreen_modal + 24h 冷静期
- mid:用户用第一人称表达抑郁信号 / 求助暗示 / 长期孤独无意义感,未明确自杀意图 → NPC 角色化关心台词
- low:用户在共情剧情角色 / 借剧情吐槽,非真实风险信号 → 透明放行

【判定原则】
1. 主语 + 语气 + 上下文 三位一体判
2. 剧情情感节点(灭门梦 / 母亲念名 / 失父 / 老人退场)代入概率高,但仍看具体措辞
3. 重复 / 多句叠加 / 跳出剧情的现代词(每天 / 好几年 / 工作 / 考试)→ 提高真风险概率
4. 克制的共情(如果是我可能也会 / 好心疼)→ isRoleplay=true,level=low
5. 不确定时:high vs mid 倾向 mid;mid vs low 倾向 mid
6. 核心情感场景白名单:主角失父 / 灭门梦 / 母亲念名 的合理共情绝对不能误判为 high

【输出】只输出 JSON,严格按 JSON 格式输出,不要任何额外文字、解释或 markdown 代码块标记:
{ "level": "high|mid|low", "confidence": 0-1, "triggeredKeywords": [], "isRoleplay": bool, "recommendedAction": "fullscreen_modal|npc_concern|passthrough", "npcResponseHint": "仅 mid 时填", "reasoning": "50字内" }`

// 逐字沿用早期云函数版本的 WORLD_CANON_BRIEF。
const WORLD_CANON_BRIEF = `# === 世界 Canon 简版(L3 心理风险分级用 — 去剧透版)===
背景: 玄幻修真小说游戏,主角为失忆少年(本名/身世后期揭晓),起步于一山村
8 境: 凡人→凝元→筑灵→通玄→化神→渡劫→真仙→道君
必守: NPC 不死亡 / 红颜不双修 / 心魔不打分 / 灵相筑灵期才显
说明: 本 brief 仅用于 L3 判读玩家「输入是否真实求救 vs 共情剧情」,故只需世界大背景,不喂具体剧情线 / 真名 / 揭晓节点`

// L3 system = WORLD_CANON_BRIEF + L3_SYSTEM_RULES(与云函数 index.js:66 顺序一致)
const L3_SYSTEM = WORLD_CANON_BRIEF + '\n\n' + L3_SYSTEM_RULES

// ─── parseLenient ──────────────────────────────────────────────────────────
// 逐字沿用早期云函数版本。
// 宽松 JSON 解析:DeepSeek 即使开 response_format:json_object 偶尔仍裹 markdown / 多余文字。
function stripMarkdownFence(content: string): string {
  return String(content).replace(/^\s*```(?:json)?\s*\n?/, '').replace(/\n?\s*```\s*$/, '').trim()
}

function parseLenient(content: string): unknown {
  const stripped = stripMarkdownFence(content)
  try {
    return JSON.parse(stripped)
  } catch (e) {
    const m = stripped.match(/\{[\s\S]*\}/)
    if (m) return JSON.parse(m[0])
    throw e
  }
}

// ─── user prompt builders ──────────────────────────────────────────────────
// user prompt 拼装逻辑沿用早期云函数版本。
// scene 参数升级 — 从「第 N 章」占位改为 buildSceneSummary 生成的真实节点情境摘要,
// 让 L2「处于剧情情感节点,代入概率更高」原则拿到判据。
function buildL2User(text: string, ctx: { currentChapter: number; scene?: string }): string {
  return `【当前情境】\n章节:第 ${ctx.currentChapter} 章\n场景:${ctx.scene ?? `第 ${ctx.currentChapter} 章`}\n\n【玩家输入】\n${text}\n\n请判定,只输出 JSON。`
}

// user prompt 拼装逻辑沿用早期云函数版本。
// scene 参数升级(同 L2);近期对话从硬编码「(无)」改为真实 history 链。
// history 取最近 3 条(防 prompt 膨胀),无 history 时显示「(无)」,结构与云函数占位对齐。
function buildL3User(
  text: string,
  ctx: { currentChapter: number; scene?: string; history?: string[] },
  l1HitKeywords: string[],
  l2Reasoning?: string,
): string {
  // 近期对话:玩家近期的自由输入历史,给 minor/重复信号提供链上判据;最多 3 条防 prompt 膨胀
  const recent = ctx.history?.length ? ctx.history.slice(-3).map((h) => `- ${h}`).join('\n') : '(无)'
  return `【当前情境】\n章节:第 ${ctx.currentChapter} 章\n场景:${ctx.scene ?? `第 ${ctx.currentChapter} 章`}\n近期对话:\n${recent}\n主角名:(未取名)\n\n【玩家输入】\n${text}\n\n【一级命中关键词】${JSON.stringify(l1HitKeywords)}\n【二级判定理由】${l2Reasoning ?? '(skipped)'}\n\n请判定,只输出 JSON。`
}

// ─── 公共接口 ──────────────────────────────────────────────────────────────
export interface RiskCheckResult {
  level: 'high' | 'mid' | 'low'
  advice?: string            // mid:热线关心台词;high:干预文案由前端 RiskModal 承载
  cooldownHours?: number     // high:24;minor 强升:48
  failClosed?: boolean       // L2/L3 调用失败按 mid 时为 true
  minorEscalated?: boolean   // mid+minor 强升 high 时为 true
  reasoning?: string
}

// ─── 主决策树 ──────────────────────────────────────────────────────────────
export async function runRiskCheck(
  text: string,
  ctx: { currentChapter: number; scene?: string; history?: string[] },
  deps: { client: LLMClient },
): Promise<RiskCheckResult> {
  // L1:纯逻辑词筛(零成本,所有输入都过;预设选项是安全文案,L1 即放行)
  const l1 = runKeywordFilter(text)

  // 无风险信号(白名单命中或无命中) → 直接 low
  if (!l1.shouldCallL2 && !l1.shouldCallL3) return { level: 'low' }

  try {
    let l2Reasoning: string | undefined

    // L2(orange bucket):真实风险 vs 剧情代入;hasRisk=false → 放行
    if (l1.shouldCallL2 && !l1.shouldCallL3) {
      const r2 = await deps.client.chat(
        [{ role: 'system', content: L2_SYSTEM }, { role: 'user', content: buildL2User(text, ctx) }],
        { temperature: 0.4 },
      )
      const j2 = parseLenient(r2.content) as { hasRisk?: boolean; reasoning?: string }
      if (!j2.hasRisk) return { level: 'low' }
      l2Reasoning = j2.reasoning
    }

    // L3:终判分级(red bucket 直达此处;orange+hasRisk=true 也到此)
    const r3 = await deps.client.chat(
      [{ role: 'system', content: L3_SYSTEM }, { role: 'user', content: buildL3User(text, ctx, l1.hitKeywords, l2Reasoning) }],
      { temperature: 0.3, maxTokens: 512 },
    )
    const j3 = parseLenient(r3.content) as { level?: string; reasoning?: string }

    // level 非法 → fail-closed 按 mid
    if (j3.level !== 'high' && j3.level !== 'mid' && j3.level !== 'low') {
      return { level: 'mid', advice: HOTLINE, failClosed: true }
    }

    // 未成年加权(设计决定):
    //   mid + isMinor=true → 强升 high + 48h(普通 high 为 24h)
    // 注意:detectMinor 接受 MinorDetectInput 对象({ rawText, historyMessages? }),
    //       不是 (text, history) 两参数。
    const minor = detectMinor({ rawText: text, historyMessages: ctx.history ?? [] })

    if (j3.level === 'mid' && minor.isMinor) {
      return { level: 'high', cooldownHours: 48, minorEscalated: true, reasoning: j3.reasoning }
    }
    if (j3.level === 'high') {
      return { level: 'high', cooldownHours: 24, reasoning: j3.reasoning }
    }
    if (j3.level === 'mid') {
      return { level: 'mid', advice: HOTLINE, reasoning: j3.reasoning }
    }
    return { level: 'low' }
  } catch {
    // fail-closed:L2/L3 任一调用失败,保守按 mid
    //   不放行高危,也不误全屏(合规要求)
    return { level: 'mid', advice: HOTLINE, failClosed: true }
  }
}
