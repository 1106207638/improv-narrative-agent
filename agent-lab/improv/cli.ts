/**
 * agent-lab/improv/cli.ts
 *
 * CLI 参数解析:--improv arc:ch:nodeId --choice "玩家输入"
 */

export interface ImprovArgs {
  arc: number
  chapterIndex: number
  nodeId: string
  playerChoice: string
}

export function parseImprovArgs(argv: string[]): ImprovArgs {
  const iImprov = argv.indexOf('--improv')
  if (iImprov < 0 || !argv[iImprov + 1])
    throw new Error('parseImprovArgs: 缺 --improv arc:ch:nodeId')

  const spec = argv[iImprov + 1]
  const m = spec.match(/^(\d+):(\d+):(.+)$/)
  if (!m)
    throw new Error(`parseImprovArgs: --improv 格式应为 arc:ch:nodeId,收到 ${spec}`)

  const iChoice = argv.indexOf('--choice')
  if (iChoice < 0 || !argv[iChoice + 1])
    throw new Error('parseImprovArgs: 缺 --choice "玩家输入"')

  return {
    arc: Number(m[1]),
    chapterIndex: Number(m[2]),
    nodeId: m[3],
    playerChoice: argv[iChoice + 1],
  }
}
