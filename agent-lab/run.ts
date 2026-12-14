/**
 * 手跑入口:读 agent-lab/.env 的 DEEPSEEK_API_KEY → 对一组章节跑 runner → 落 runs/。
 * 用法:在仓库根执行
 *   npx tsx --env-file=agent-lab/.env agent-lab/run.ts v1-baseline 1:1 1:2
 *   npx tsx --env-file=agent-lab/.env agent-lab/run.ts l2b-test 1:1 --arch=l2b-concat
 * (tsx 已在 devDependencies,无需额外安装;它直跑 .ts + 解析无扩展名 import,故不必 --experimental-strip-types。)
 * 参数:
 *   argv[2+] 中不以 -- 开头的参数:第一个为 runLabel,其余为 "arc:chapter" 章节列表(缺省跑 Arc1 c1)。
 *   --arch=l1|l2b-concat|l2b-editor|l3  选择 pipeline 架构(默认 l1)。
 */
import path from 'node:path'
import { DeepSeekClient, MODEL_JUDGE, type LLMClient } from './llm/client'
import { createRunner, type ChapterSpec } from './eval/runner'
import { createPipeline, type Pipeline } from './agents/pipeline'
import { createL2bPipeline } from './agents/pipeline-l2b'
import { createL3Pipeline } from './agents/pipeline-l3'

const ARCHES = ['l1', 'l2b-concat', 'l2b-editor', 'l3'] as const
type Arch = (typeof ARCHES)[number]

function pickMakePipeline(arch: Arch): (client: LLMClient) => Pipeline {
  switch (arch) {
    case 'l1':
      return (c) => createPipeline(c)
    case 'l2b-concat':
      return (c) => createL2bPipeline(c, { stitchMode: 'concat' })
    case 'l2b-editor':
      return (c) => createL2bPipeline(c, { stitchMode: 'editor' })
    case 'l3':
      return (c) => createL3Pipeline(c)
    default: {
      const _x: never = arch
      throw new Error(`unreachable arch: ${_x}`)
    }
  }
}

async function main() {
  // --improv 短路:优先于 arch 解析,不影响现有 L1/L2-b/L3 跑批路径
  if (process.argv.includes('--improv')) {
    const { parseImprovArgs } = await import('./improv/cli')
    const { buildImprovBrief } = await import('./improv/brief')
    const { createImprovEngine } = await import('./improv/engine')
    const { streamReplay } = await import('./improv/stream')
    const { DeepSeekClient, MODEL_JUDGE } = await import('./llm/client')
    const a = parseImprovArgs(process.argv)
    const key = process.env.DEEPSEEK_API_KEY
    if (!key) { console.error('需 DEEPSEEK_API_KEY'); process.exit(1) }
    const gen = new DeepSeekClient({ apiKey: key })
    const judge = new DeepSeekClient({ apiKey: key, model: MODEL_JUDGE })
    const brief = buildImprovBrief(a)
    const engine = createImprovEngine(gen, judge)
    const r = await engine.run(brief)
    for await (const ch of streamReplay(r.narration)) process.stdout.write(ch)
    console.log('\n\n--- trace ---')
    console.log(JSON.stringify(r.trace, null, 2))
    process.exit(0)
  }

  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) {
    console.error('缺 DEEPSEEK_API_KEY(复制 agent-lab/.env.example 为 agent-lab/.env 填真值,或 --env-file=agent-lab/.env)')
    process.exit(1)
  }
  // argv:[node, run.ts, runLabel, ...章节, 可选 --arch=l1|l2b-concat|l2b-editor|l3]
  const rest = process.argv.slice(2)
  const archArg = rest.find((a) => a.startsWith('--arch='))
  const archRaw = archArg ? archArg.slice('--arch='.length) : 'l1'
  if (!ARCHES.includes(archRaw as Arch)) {
    console.error(`未知 --arch=${archRaw},应为 ${ARCHES.join(' | ')}`)
    process.exit(1)
  }
  const arch = archRaw as Arch
  const positional = rest.filter((a) => !a.startsWith('--'))
  const runLabel = positional[0] ?? `run-${Date.now()}`
  const specs: ChapterSpec[] = positional.slice(1).map((s) => {
    const [arc, ch] = s.split(':').map(Number)
    if (!Number.isFinite(arc) || !Number.isFinite(ch)) {
      throw new Error(`章节格式错误:「${s}」,应为 arc:chapter(如 1:1)`)
    }
    return { arc, chapterIndex: ch }
  })
  const chapters = specs.length ? specs : [{ arc: 1, chapterIndex: 1 }]

  // judge 独立化(L2-a):生成端用默认 v4-flash;judge 端用 v4-pro 独立 client,减轻自评偏袒。
  const generationClient = new DeepSeekClient({ apiKey })
  const judgeClient = new DeepSeekClient({ apiKey, model: MODEL_JUDGE })
  const runner = createRunner({ generationClient, judgeClient, makePipeline: pickMakePipeline(arch) })
  const outDir = path.resolve(process.cwd(), 'agent-lab/runs')
  const report = await runner.run({ runLabel, chapters, outDir })

  console.log(`\n=== run「${runLabel}」(arch=${arch})完成 ===`)
  console.log(`章节 ${report.chapterCount} · 总均分 ${report.aggregate.overall.toFixed(2)} · gate 通过 ${report.gatePassCount}/${report.chapterCount}`)
  console.log(`报告:agent-lab/runs/${runLabel}.json + .md`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
