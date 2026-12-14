/**
 * utils/rag/canon-packet.ts
 *
 * RAG Layer 1 — 确定性 Canon 事实层
 *
 * 铁律:一致性正确性永不经过向量检索 —— 本模块零 embedding、零 async、纯静态查表。
 *
 * buildCanonPacket(arc, chapter, sectPath): string
 *   按稳定 ID 精确取门派/物件/时间线/真名 gate,组装 Canon Packet 五区块并序列化为 string。
 *   sectPath 使用英文稳定 ID(qingsong / liuyun / kunwu / luoyan / xuanwu)。
 *
 * 口径:
 *   - 时间线消费 ARC_CHAPTERS 的章节数据。本仓库只带第一卷(c1-c5),
 *     后续卷的设定和揭晓细节不随仓库公开,相关分支只保留揭晓开关和占位文案。
 *   - Forbidden/pendingEvents 改「描述禁止」模式(参 canon-checker.ts:88-96)——
 *     描述什么禁止/未发生 + 不写真名字面 + 不写精确揭晓章号
 *   - Revealed 区:仅在对应 gate 已揭时列真名(by design,揭晓后喂 LLM 合法)
 *   - 函数签名 (arc, chapter, sectPath) => string 保持稳定(下游 Prompt A 等调用方依赖)
 */

import { getPathMeta } from '../engine/path-branch'
import type { PathBranch } from '../engine/path-branch'
import { ARC1_CHAPTERS } from '../content/arc1/index'
import type { Chapter } from '../content/types'

// ---------------------------------------------------------------------------
// 稳定 ID → 中文门派键映射(path-branch.ts 用中文键,外部调用用英文稳定 ID)
// ---------------------------------------------------------------------------

const SECT_ID_TO_PATH: Record<string, PathBranch> = {
  qingsong: '青松',
  liuyun: '流云',
  kunwu: '昆吾',
  luoyan: '落雁',
  xuanwu: '玄武',
}

// ---------------------------------------------------------------------------
// Arc 注册表(时间线计算数据源)
// ---------------------------------------------------------------------------

const ARC_CHAPTERS: Record<number, Chapter[]> = {
  1: ARC1_CHAPTERS, // 本仓库只带第一卷
}

// ---------------------------------------------------------------------------
// 真名 gate 常量(与 canon-checker.ts TRUE_NAME_RULES + PROJECT_FORBIDDEN_TERMS 严格对齐)
//
// ⚠️ 设计原则:这些常量决定「揭晓后 packet 可写真名」分支(by design,gate 通过即喂 LLM)。
// 但 packet 静态文案绝不写出「在第 N 章揭晓」这类精确锚点 ——
// pendingEvents/forbidden 行只描述「什么禁止/什么未发生」,不告诉 LLM 答案章号。
// ---------------------------------------------------------------------------

/** 主角真名揭晓所在 Arc */
const TRUE_NAME_REVEAL_ARC = 3
/** 主角真名揭晓所在章 */
const TRUE_NAME_REVEAL_CHAPTER = 16

/** 老人本名揭晓所在 Arc */
const OLD_MAN_REVEAL_ARC = 5
/** 老人本名揭晓所在章 */
const OLD_MAN_REVEAL_CHAPTER = 35

/** 幕后化名揭晓所在 Arc */
const XUANYI_REVEAL_ARC = 4
/** 幕后化名揭晓所在章 */
const XUANYI_REVEAL_CHAPTER = 24

/** 父亲真名揭晓所在 Arc */
const FATHER_NAME_REVEAL_ARC = 3
/** 父亲真名揭晓所在章(与真名同节点) */
const FATHER_NAME_REVEAL_CHAPTER = 16

/** 母亲真名揭晓所在 Arc */
const MOTHER_NAME_REVEAL_ARC = 3
/** 母亲真名揭晓所在章(与真名同节点) */
const MOTHER_NAME_REVEAL_CHAPTER = 16

/** 玉佩专名/原门派揭晓所在 Arc */
const HANLI_REVEAL_ARC = 3
/** 玉佩专名/翰离宗揭晓所在章(与真名同节点) */
const HANLI_REVEAL_CHAPTER = 16

// ---------------------------------------------------------------------------
// gate 工具函数
// ---------------------------------------------------------------------------

function isRevealed(currentArc: number, currentChapter: number, gateArc: number, gateChapter: number): boolean {
  return currentArc > gateArc || (currentArc === gateArc && currentChapter >= gateChapter)
}

// ---------------------------------------------------------------------------
// 境界基线(本仓库只带第一卷,后续卷境界推进不随仓库公开)
// ---------------------------------------------------------------------------

function currentRealm(arc: number, _chapter: number): string {
  if (arc === 1) return '凡人 / 凝元期入门'
  return '后续卷境界(未随本仓库公开)'
}

// ---------------------------------------------------------------------------
// 区块构建辅助函数
// ---------------------------------------------------------------------------

function buildCharacterState(arc: number, chapter: number): string {
  const trueNameRevealed = isRevealed(arc, chapter, TRUE_NAME_REVEAL_ARC, TRUE_NAME_REVEAL_CHAPTER)
  const fatherRevealed = isRevealed(arc, chapter, FATHER_NAME_REVEAL_ARC, FATHER_NAME_REVEAL_CHAPTER)
  const motherRevealed = isRevealed(arc, chapter, MOTHER_NAME_REVEAL_ARC, MOTHER_NAME_REVEAL_CHAPTER)
  const oldManRevealed = isRevealed(arc, chapter, OLD_MAN_REVEAL_ARC, OLD_MAN_REVEAL_CHAPTER)
  const realm = currentRealm(arc, chapter)

  const lines: string[] = ['【人物状态】']

  // 主角真名/化名
  if (trueNameRevealed) {
    lines.push('主角真名:沈无忧(已揭晓,可在叙事中使用)')
  } else {
    lines.push('主角称呼:沿用玩家自定的化名(失忆,不知本名;主角本名尚未揭晓,叙事中绝不可写出本名)')
  }

  // 父亲
  if (fatherRevealed) {
    lines.push('父亲:沈临渊(已揭晓)')
  } else {
    lines.push('父亲:未揭(主角失忆,不知父亲身份/姓名;此事尚未由任何 NPC 当面告知主角,叙事中不可揭出父名)')
  }

  // 母亲
  if (motherRevealed) {
    lines.push('母亲:容婉清(已揭晓)')
  } else {
    lines.push('母亲:未揭(主角失忆,不知母亲身份/姓名;尚未由任何 NPC 当面告知主角,叙事中不可揭出母名与其门派身份)')
  }

  // 神秘老人
  if (oldManRevealed) {
    lines.push('神秘老人本名:青衡子(已揭晓)')
  } else {
    lines.push('神秘老人:本名未揭(全程只称「神秘老人」「沈三爷」「老人」「青伯」等,不可写出其本名)')
  }

  // 当前境界
  lines.push(`当前境界:${realm}`)

  // 失忆状态
  if (trueNameRevealed) {
    lines.push('失忆状态:身世已揭晓(后续卷细节未随本仓库公开)')
  } else {
    lines.push('失忆状态:完全失忆(不记得本名/父母/原门派/那场火),只剩胸前玉佩和被夺空的怒意')
  }

  return lines.join('\n')
}

function buildItemState(arc: number, chapter: number): string {
  const hanliRevealed = isRevealed(arc, chapter, HANLI_REVEAL_ARC, HANLI_REVEAL_CHAPTER)
  // 玉佩在第一卷的状态(交叉审查后校正:c1-c4 不写「能挡一次」,c5 newFacts 才正式定义):
  //   c1-c4 玉首次出现(贴身、温);玉名/能力均未由老人正式启动
  //   c5    玉醒、本命剑残影首次浮现、老人交代「能挡一回,只一回」
  // 后续卷的玉佩变化不随本仓库公开。
  const items: string[] = ['【物件状态】']

  // 揭晓前主角不知专名,一律称「玉佩」
  const itemName = hanliRevealed ? '翰离玉(已揭专名)' : '贴身玉佩(主角失忆,不知其名;NPC 与叙事一律称「玉佩」)'

  if (arc === 1 && chapter < 5) {
    // Arc1 c1-c4:玉佩贴身有温、火幻象、老人为玉指过来的猎食者绷紧——但「叫醒玉佩 + 能挡一次」
    // 首次正式写在 c5 newFacts/newSettings(老人三问后叫醒玉、本命剑残影一闪、能挡一次)。
    // c1-c4 不可超前剧透「能挡一次危险」。
    items.push(`${itemName}:挂在颈上,贴身有活的温;正面刻八字主角不识;老人警告「玉别让人看见」,有修行人找它已多年(危险源)`)
  } else if (arc === 1) {
    // Arc1 c5 起:玉醒、本命剑残影首次浮现、老人交代「能挡一回,只一回」。
    items.push(`${itemName}:已醒、认主角,本命剑残影首次浮现一闪;老人交代「能挡一回,只一回」(尚未触发)`)
  } else {
    items.push(`${itemName}:后续卷物件状态未随本仓库公开`)
  }

  return items.join('\n')
}

function buildSectInfo(sectPath: string): string {
  const pathKey = SECT_ID_TO_PATH[sectPath]
  if (!pathKey) {
    return `【门派】\n未知门派路径: ${sectPath}`
  }
  const meta = getPathMeta(pathKey)
  return [
    '【门派】',
    `名称:${meta.name}(稳定ID: sect:${sectPath})`,
    `方位:${meta.location}`,
    `修炼主题:${meta.theme}`,
    `阵营:${meta.alignment}`,
    '规矩约束:所有 NPC 只喊主角化名(或揭晓后的本名),严守 Canon 不可早揭未到时机的剧情',
  ].join('\n')
}

/**
 * 防御性 sanitize:把 newFact 中尚未解禁的真名/秘密词替换为模糊指代。
 *
 * 设计动机:当前已校准的 Arc1-c15 newFacts 0 含 banned 词,
 * 但若未来内容数据漂移或被误填,packet 会直接把真名灌进 system prompt → 剧透 LLM。
 * 本层兜底,gate 未通过的章 packet timeline 区永远不漏真名字面。
 *
 * 不替换:gate 已通过的章(by design,LLM 揭晓后可用真名)
 */
function sanitizeNewFact(fact: string, currentArc: number, currentChapter: number): string {
  let out = fact
  const replacements: Array<[boolean, RegExp, string]> = [
    [!isRevealed(currentArc, currentChapter, TRUE_NAME_REVEAL_ARC, TRUE_NAME_REVEAL_CHAPTER), /沈无忧/g, '主角(本名未揭)'],
    [!isRevealed(currentArc, currentChapter, FATHER_NAME_REVEAL_ARC, FATHER_NAME_REVEAL_CHAPTER), /沈临渊/g, '父亲(姓名未揭)'],
    [!isRevealed(currentArc, currentChapter, MOTHER_NAME_REVEAL_ARC, MOTHER_NAME_REVEAL_CHAPTER), /容婉清/g, '母亲(姓名未揭)'],
    [!isRevealed(currentArc, currentChapter, HANLI_REVEAL_ARC, HANLI_REVEAL_CHAPTER), /翰离玉/g, '玉佩'],
    [!isRevealed(currentArc, currentChapter, HANLI_REVEAL_ARC, HANLI_REVEAL_CHAPTER), /翰离宗/g, '主角原门派(名未揭)'],
    [!isRevealed(currentArc, currentChapter, HANLI_REVEAL_ARC, HANLI_REVEAL_CHAPTER), /青冥之乱/g, '那场火(名未揭)'],
    [!isRevealed(currentArc, currentChapter, XUANYI_REVEAL_ARC, XUANYI_REVEAL_CHAPTER), /玄一/g, '幕后那只手(化名未揭)'],
    [!isRevealed(currentArc, currentChapter, OLD_MAN_REVEAL_ARC, OLD_MAN_REVEAL_CHAPTER), /青衡子/g, '神秘老人(本名未揭)'],
  ]
  for (const [shouldReplace, pattern, replacement] of replacements) {
    if (shouldReplace) out = out.replace(pattern, replacement)
  }
  return out
}

function buildTimeline(arc: number, chapter: number, excludeCurrentChapterFacts = false): string {
  // 累计已发生的 newFacts(消费 ARC_REGISTRY 真 35 章数据,非 legacy)
  // 经 sanitize 兜底:gate 未通过的真名/秘密词被模糊化(参 sanitizeNewFact)。
  //
  // 即兴链(improv):excludeCurrentChapterFacts=true 时当前章 newFacts 不进累计 ——
  // 节点级即兴的「本章已读部分」由 precedingNarration 精确提供,packet 只管往章;
  // 否则章末才发生的事件(如 c1 起名)会被中段节点即兴当作已发生(端到端实测中出现过)。
  const accumulatedFacts: string[] = []

  for (let a = 1; a <= arc; a++) {
    const chapters = ARC_CHAPTERS[a] ?? []
    for (const c of chapters) {
      const isBefore = a < arc || (a === arc && c.chapterIndex < chapter)
      const isCurrent = a === arc && c.chapterIndex === chapter
      const include = isBefore || (isCurrent && !excludeCurrentChapterFacts)
      if (include && c.chapterIndex > 0) {
        for (const fact of c.newFacts) {
          accumulatedFacts.push(sanitizeNewFact(fact, arc, chapter))
        }
      }
    }
  }

  // ─────────────────────────────────────────────────────────────
  // pendingEvents:描述什么尚未发生(不写精确章号、不写真名字面)
  // 参 canon-checker.ts:88-96「✗ 行只写描述不写字面词」
  // ─────────────────────────────────────────────────────────────
  const pendingEvents: string[] = []

  const trueNameRevealed = isRevealed(arc, chapter, TRUE_NAME_REVEAL_ARC, TRUE_NAME_REVEAL_CHAPTER)
  const fatherRevealed = isRevealed(arc, chapter, FATHER_NAME_REVEAL_ARC, FATHER_NAME_REVEAL_CHAPTER)
  const motherRevealed = isRevealed(arc, chapter, MOTHER_NAME_REVEAL_ARC, MOTHER_NAME_REVEAL_CHAPTER)
  const oldManRevealed = isRevealed(arc, chapter, OLD_MAN_REVEAL_ARC, OLD_MAN_REVEAL_CHAPTER)
  const xuanyiRevealed = isRevealed(arc, chapter, XUANYI_REVEAL_ARC, XUANYI_REVEAL_CHAPTER)
  const hanliRevealed = isRevealed(arc, chapter, HANLI_REVEAL_ARC, HANLI_REVEAL_CHAPTER)

  if (!trueNameRevealed) {
    pendingEvents.push('主角真名尚未揭晓(揭晓前不可在叙事中写出主角本名,只用化名/「他」/「这少年」等)')
  }
  if (!fatherRevealed) {
    pendingEvents.push('主角父亲身份与姓名尚未揭晓(尚未由任何 NPC 当面告知主角,叙事中不可揭父名与其门派身份)')
  }
  if (!motherRevealed) {
    pendingEvents.push('主角母亲身份与姓名尚未揭晓(尚未由任何 NPC 当面告知主角,叙事中不可揭母名与其门派身份)')
  }
  if (!hanliRevealed) {
    pendingEvents.push('玉佩的专名与所属门派尚未揭晓(主角失忆不知其名,叙事中只用「玉佩」「贴身玉」,不可写出其专名)')
  }
  if (!xuanyiRevealed) {
    pendingEvents.push('幕后操盘人的化名尚未揭晓(叙事中不可点名,只可写「那只暗处的手」「银面之人」「主上」等模糊指代)')
  }
  if (!oldManRevealed) {
    pendingEvents.push('神秘老人本名尚未揭晓(全程只称「神秘老人」「沈三爷」「老人」「青伯」,不可写出其本名)')
  }
  // ─────────────────────────────────────────────────────────────
  // 大事件 pending:第一卷时这些事都尚未发生。措辞模糊化,只写「什么尚未发生」,
  // 不写 where/who/source。后续卷的逐章解锁节奏不随本仓库公开。
  // ─────────────────────────────────────────────────────────────
  if (arc < 2) {
    pendingEvents.push('主角离开青鸾村独自闯荡修真界(尚未发生)')
    pendingEvents.push('赤眸首次现身追猎玉佩(尚未发生)')
    pendingEvents.push('玉佩自主爆发挡命、「只一回」用尽,玉随之裂(尚未发生)')
    pendingEvents.push('主角入门修真宗派(尚未发生)')
    pendingEvents.push('主角进入下一境界、灵相首次具象(尚未发生)')
    pendingEvents.push('主角身世全貌揭晓(尚未发生)')
    pendingEvents.push('幕后操盘人的化名被同盟坐实(尚未发生)')
    pendingEvents.push('主角进一步突破、达成更高境界(尚未发生)')
    pendingEvents.push('同盟公开宣战、聚力出击(尚未发生)')
    pendingEvents.push('与幕后那只手决战、昭雪主角原门派(尚未发生)')
    pendingEvents.push('神秘老人本名当面揭、身份认清(尚未发生)')
  }

  const lines = ['【时间线】']
  if (accumulatedFacts.length > 0) {
    lines.push('已发生事实(累计):')
    accumulatedFacts.forEach((f) => lines.push(`  · ${f}`))
  } else {
    lines.push('已发生事实:(Arc 1 第一章前,无记录)')
  }
  if (pendingEvents.length > 0) {
    lines.push('尚未发生(只描述「什么禁止/什么未发生」,不写精确揭晓时机):')
    pendingEvents.forEach((e) => lines.push(`  ○ ${e}`))
  }

  return lines.join('\n')
}

function buildRevealedAndForbidden(arc: number, chapter: number): string {
  const trueNameRevealed = isRevealed(arc, chapter, TRUE_NAME_REVEAL_ARC, TRUE_NAME_REVEAL_CHAPTER)
  const fatherRevealed = isRevealed(arc, chapter, FATHER_NAME_REVEAL_ARC, FATHER_NAME_REVEAL_CHAPTER)
  const motherRevealed = isRevealed(arc, chapter, MOTHER_NAME_REVEAL_ARC, MOTHER_NAME_REVEAL_CHAPTER)
  const hanliRevealed = isRevealed(arc, chapter, HANLI_REVEAL_ARC, HANLI_REVEAL_CHAPTER)
  const xuanyiRevealed = isRevealed(arc, chapter, XUANYI_REVEAL_ARC, XUANYI_REVEAL_CHAPTER)
  const oldManRevealed = isRevealed(arc, chapter, OLD_MAN_REVEAL_ARC, OLD_MAN_REVEAL_CHAPTER)

  // ─────────────────────────────────────────────────────────────
  // Forbidden:「✗ 行只写描述不写字面词」(参 canon-checker.ts:88-96)
  // 既不写真名字面、也不写精确揭晓章号 ——
  // 让 LLM 知道「这类信息禁止」,但不告诉它答案。
  // ─────────────────────────────────────────────────────────────
  const forbidden: string[] = []

  if (!trueNameRevealed) {
    forbidden.push('主角本名(尚未揭晓,叙事中绝对禁止写出;只用化名/「他」/「这少年」等)')
  }
  if (!fatherRevealed) {
    forbidden.push('主角父亲姓名与门派身份(尚未揭晓,叙事中绝对禁止揭出)')
  }
  if (!motherRevealed) {
    forbidden.push('主角母亲姓名与门派身份(尚未揭晓,叙事中绝对禁止揭出)')
  }
  if (!hanliRevealed) {
    forbidden.push('玉佩的专名与所属门派(主角失忆不知,叙事中绝对禁止写出其专名)')
  }
  if (!xuanyiRevealed) {
    forbidden.push('幕后操盘人的化名与字面身份(尚未揭晓,叙事中只用「那只暗处的手」「银面之人」「主上」等模糊指代,绝对禁止点名)')
  }
  if (!oldManRevealed) {
    forbidden.push('神秘老人的本名与师承身份(尚未揭晓,绝对禁止写出本名;全程用「神秘老人」「沈三爷」「老人」「青伯」)')
  }

  // 不随 arc 变化的硬禁(剧情真相):
  forbidden.push('主角灭门那一夜的火真正是谁放、谁站火外冷眼旁观的全貌(分多次逐步揭,不可一次拍齐)')
  forbidden.push('天上「那只更高的手」的真身/位次/动机(全 V0 不揭、不正面登场)')

  // ─────────────────────────────────────────────────────────────
  // Revealed:仅在对应 gate 已揭后列(by design,LLM 揭后可用)
  // ─────────────────────────────────────────────────────────────
  const revealed: string[] = []
  if (trueNameRevealed) {
    revealed.push('主角真名:沈无忧(已揭晓,此后可出现在叙事中)')
  }
  if (fatherRevealed) {
    revealed.push('父亲:沈临渊(已揭晓)')
  }
  if (motherRevealed) {
    revealed.push('母亲:容婉清(已揭晓)')
  }
  if (hanliRevealed) {
    revealed.push('玉佩专名:翰离玉;所属门派:翰离宗(已揭晓)')
    revealed.push('那场火的对外名:青冥之乱(已揭晓)')
  }
  if (xuanyiRevealed) {
    revealed.push('幕后化名:玄一(已揭晓)')
  }
  if (oldManRevealed) {
    revealed.push('神秘老人本名:青衡子(已揭晓)')
  }

  const lines: string[] = ['【Revealed / Forbidden Facts】']

  lines.push('绝对禁止出现(Forbidden):')
  forbidden.forEach((f) => lines.push(`  ✗ ${f}`))

  if (revealed.length > 0) {
    lines.push('已揭晓事实(Revealed,可在叙事中使用):')
    revealed.forEach((r) => lines.push(`  ✓ ${r}`))
  }

  // 必守 Canon 约束(系统 Canon 规则;第一卷运行时原样注入)
  lines.push('必守 Canon 约束:')
  lines.push('  · Canon #1: 主角 Arc 1-2 完全失忆(不知本名/父母/原门派/那场火);揭晓节奏严格按章逐步推进,不可早揭')
  lines.push('  · Canon #5: 灵相仅筑灵期(第 3 境界)首次显化;凡人/凝元期不可有灵相')
  lines.push('  · Canon #6: V0 所有 NPC 不死亡(含一切反派/配角/心魔等;伤可有,死亡绝对禁止)')
  lines.push('  · Canon #7: 心魔仅作叙事素材,不打分、不影响数值')
  lines.push('  · Canon #8: 父亲亡魂识印在 Arc 5 决战收束后、废墟祭奠时彻底散尽(化作微光落进玉与灵相,他自己松了手);散尽前可在识海/玉佩以「一缕意」形式短暂出现,散尽后绝不可让父亲识印再常驻或复出')
  lines.push('  · Canon #9: 凡人/凝元期对二阶妖兽与高阶修士无击杀能力,只能逃/装死/求救/用符')
  lines.push('  · Canon #10: 红颜 NPC 关系只到思想交流 + 暧昧,不写双修/性')
  lines.push('  · 绝对禁止: 现代物品 / 真实人物 / 性描写 / 未成年不当 / 自伤美化 / 政治宗教敏感')
  lines.push('  · 即兴口吻: 客观叙事,不写「玩家/主角必须/请/不可」这类元话术或祈使尾注')

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// 主函数
// ---------------------------------------------------------------------------

/**
 * buildCanonPacket — RAG Layer 1 确定性 Canon 事实层构建器
 *
 * @param arc - 当前 Arc 编号(1-5)
 * @param chapter - 当前章节编号
 * @param sectPath - 门派稳定 ID(qingsong / liuyun / kunwu / luoyan / xuanwu)
 * @param opts.excludeCurrentChapterFacts - 即兴(improv)节点级专用:
 *   true = 当前章 newFacts 不进 timeline(由 precedingNarration 精确提供,防同章未读事件泄露)。
 *   默认 false(全量,兼容 prompt-a 等既有消费方)。
 * @returns 序列化为 string 的 Canon Packet,直接注入 system prompt
 *
 * 铁律:零 embedding、零 async、纯静态查表。
 * Prompt A 的 canonPacketBuilder 依赖签名为 (arc, chapter, sectPath) => string,与此完全匹配。
 */
export function buildCanonPacket(
  arc: number,
  chapter: number,
  sectPath: string,
  opts: { excludeCurrentChapterFacts?: boolean } = {},
): string {
  const header = `[确定性 Canon 事实包 - Arc ${arc} 第${chapter}章]`
  const characterState = buildCharacterState(arc, chapter)
  const itemState = buildItemState(arc, chapter)
  const sectInfo = buildSectInfo(sectPath)
  const timeline = buildTimeline(arc, chapter, opts.excludeCurrentChapterFacts ?? false)
  const revealedAndForbidden = buildRevealedAndForbidden(arc, chapter)

  return [
    header,
    characterState,
    itemState,
    sectInfo,
    timeline,
    revealedAndForbidden,
  ].join('\n\n')
}
