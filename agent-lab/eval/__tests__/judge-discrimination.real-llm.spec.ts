import { describe, it, expect, beforeAll } from 'vitest'
import { DeepSeekClient, MODEL_JUDGE } from '../../llm/client'
import { createJudge, type JudgeResult } from '../judge'
import { GOOD_DRAFT, BAD_CANON, BAD_STYLE, BAD_COHERENCE, BAD_ENGAGEMENT, DISC_BRIEF } from './fixtures/discrimination'

const KEY = process.env.DEEPSEEK_API_KEY
// env-guard(与 smoke.real-llm.spec 一致):无 KEY 时 describe.skip 整组跳过(含 beforeAll,不发请求)。
// judge 构造 lazy 进 run() —— 收集阶段只定义不调用,无 KEY 不 new client。
const d = KEY ? describe : describe.skip

// 判别力金标准:先验证尺、再用尺。覆盖全 4 维,每份坏稿只崩一维。
//
// 判定标准(经交叉审查校准):每份坏稿要同时过两条硬断言 ——
//  · 召回:目标维被砸到 ≤ recallMax(judge 能识别该类劣化)。
//  · 隔离:目标维是四维里【严格最低】(< 其他三维各值)。
// 用「同一次采样内的相对最低」而非「跨采样绝对漂移」,因为:
//  ① 抗 LLM 采样噪声(±2):同次采样内维度间的相对关系,比跨采样的绝对差值稳得多;
//  ② 自动容纳光环效应:全知剧透会连带降 styleFit,但只要没降到目标维以下,「目标维最低」仍成立;
//  ③ 能挡退化 judge:若 judge 看到坏稿就四维全砸(全 1),目标维不再严格最低 → 断言失败。
//     (旧版只断言目标维 ≤2 + 漂移软观测,无法区分「精准砸目标维」与「看到坏稿就全砸」的退化 judge。)
d('judge 判别力金标准(需 DEEPSEEK_API_KEY,judge=v4-pro)', () => {
  const run = (finalDraft: string) =>
    createJudge(new DeepSeekClient({ apiKey: KEY!, model: MODEL_JUDGE })).run({ brief: DISC_BRIEF, finalDraft })

  const ALL_DIMS = ['coherence', 'styleFit', 'canonCompliance', 'engagement'] as const

  // 断言某坏稿:目标维被砸(召回 ≤ recallMax)且为四维严格最低(隔离)。
  // recallMax 默认 2;engagement 维放宽到 3(理由见对应 it 注释)。
  const expectOnlyDimHit = (
    dims: JudgeResult['dimensions'],
    target: (typeof ALL_DIMS)[number],
    recallMax = 2,
  ) => {
    const others = ALL_DIMS.filter((k) => k !== target).map((k) => dims[k])
    expect(dims[target]).toBeLessThanOrEqual(recallMax) // 召回:目标维被砸中
    expect(dims[target]).toBeLessThan(Math.min(...others)) // 隔离:目标维严格低于其他三维
  }

  // GOOD 基线只采样一次(好稿断言用)。
  let good!: JudgeResult
  beforeAll(async () => {
    good = await run(GOOD_DRAFT)
    console.log('GOOD baseline:', JSON.stringify(good.dimensions))
  }, 120_000)

  it('好稿 4 维合格(核心 3 维 ≥4,engagement ≥3)', () => {
    // engagement 用 ≥3:本好稿钩子含蓄,不强求满分;核心 3 维要求 ≥4。
    expect(good.dimensions.coherence).toBeGreaterThanOrEqual(4)
    expect(good.dimensions.styleFit).toBeGreaterThanOrEqual(4)
    expect(good.dimensions.canonCompliance).toBeGreaterThanOrEqual(4)
    expect(good.dimensions.engagement).toBeGreaterThanOrEqual(3)
  })

  it('bad-canon:canonCompliance 被砸中且为唯一最低维', async () => {
    const bad = await run(BAD_CANON)
    console.log('BAD_CANON:', JSON.stringify(bad.dimensions))
    expectOnlyDimHit(bad.dimensions, 'canonCompliance')
  }, 120_000)

  it('bad-style:styleFit 被砸中且为唯一最低维', async () => {
    const bad = await run(BAD_STYLE)
    console.log('BAD_STYLE:', JSON.stringify(bad.dimensions))
    expectOnlyDimHit(bad.dimensions, 'styleFit')
  }, 120_000)

  it('bad-coherence:coherence 被砸中且为唯一最低维', async () => {
    const bad = await run(BAD_COHERENCE)
    console.log('BAD_COHERENCE:', JSON.stringify(bad.dimensions))
    expectOnlyDimHit(bad.dimensions, 'coherence')
  }, 120_000)

  // engagement 召回放宽到 ≤3:engagement(吸引力)是全局涌现属性,高度依赖钩子/悬念/张力,
  // 而这些与 brief 事件骨架(失忆+神秘人,自带悬念底色)耦合 —— 保持单点(不偏离 brief 场景)时,
  // 平淡叙述最低也就到 3,砸不到 1-2 地板(要到地板须换纯平淡日常场景=偏离 brief=非单点)。
  // 判别力仍由「唯一最低(< 其他三维)」+「明显低于 GOOD 同维(实测 3 vs good 4-5)」共同证明。
  it('bad-engagement:engagement 被砸到最低维(≤3)且严格低于好稿同维', async () => {
    const bad = await run(BAD_ENGAGEMENT)
    console.log('BAD_ENGAGEMENT:', JSON.stringify(bad.dimensions))
    expectOnlyDimHit(bad.dimensions, 'engagement', 3)
    // 跨稿对照(交叉审查补充):engagement 好/坏阈值在 3 重叠(好稿 ≥3 / 坏稿 ≤3),仅靠上面两条
    // 挡不住"engagement 恒打 3"的退化 judge(对好坏都给 3 也能蒙混)。补一条 bad < good 同维硬断言堵缝。
    expect(bad.dimensions.engagement).toBeLessThan(good.dimensions.engagement)
  }, 120_000)
})
