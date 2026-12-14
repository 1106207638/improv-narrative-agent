export const PATH_BRANCHES = ['青松', '流云', '昆吾', '落雁', '玄武'] as const

export type PathBranch = typeof PATH_BRANCHES[number]

export interface PathMeta {
  name: string
  location: string
  theme: string
  alignment: '正派' | '正派亦邪' | '邪派' | '散修'
}

const META: Record<PathBranch, PathMeta> = {
  青松: { name: '青松剑宗', location: '东境', theme: '剑', alignment: '正派' },
  流云: { name: '流云观', location: '中域', theme: '道', alignment: '正派' },
  昆吾: { name: '昆吾药谷', location: '西陲', theme: '医毒', alignment: '正派亦邪' },
  落雁: { name: '落雁书院', location: '南境', theme: '儒修', alignment: '正派' },
  玄武: { name: '玄武堂', location: '北疆', theme: '体修', alignment: '正派' },
}

export function isValidPath(value: string): value is PathBranch {
  return (PATH_BRANCHES as readonly string[]).includes(value)
}

export function getPathMeta(path: PathBranch): PathMeta {
  if (!META[path]) {
    throw new Error(`unknown path: ${path}`)
  }
  return META[path]
}
