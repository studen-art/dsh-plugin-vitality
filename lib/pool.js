/**
 * dsh-plugin-vitality · 收录池数据层（第二块）
 *
 * 池文件由外部工具产出（路径由 `config.poolPath` 或 `$DSH_HOME/vitality/收录池.json` 决定），本模块只做三件事：
 *   1）**永不抛**：缺文件 / 坏 JSON / 太大 / 是目录，都收敛成 `status` + 中文 `reason` + `hint`；
 *   2）**不重算 counts**：文件里的 `counts` 是侦察侧的权威结果，我们只透传；
 *      只有在我们逐条重数发现明显不一致时，追加一条 `warning`（不覆盖原值）；
 *   3）排序按约定写死：`空位 > 半空 > 有主` → 同档 `已装 > 未装` → 名字。
 *      **不按 stars/downloads 排**（热度是炫耀性状，不是判断依据）。
 *
 * 对外形状（`loadPool()` 的返回值）：
 *   {
 *     status: 'ok' | 'missing' | 'unreadable' | 'invalid' | 'too-large',
 *     reason, hint,                  // 非 ok 时给人看的中文说明
 *     file: {exists, size, mtimeMs},
 *     generatedAt, counts,           // 文件原样透传
 *     items: [...],                  // 归一 + 排序后的行
 *     warnings: [...],
 *     elapsedMs
 *   }
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 可移植目录：$DSH_HOME/vitality（与 snapshot.js 同一套约定）。 */
function vitalityDir(env = process.env) {
  const home = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME : path.join(os.homedir(), '.dsh')
  return path.join(home, 'vitality')
}

/** 纯查存：取第一个存在的候选；全不存在返回第一个候选（不抛）。 */
function pickExisting(candidates) {
  const list = (candidates || []).filter((p) => typeof p === 'string' && p !== '')
  for (const p of list) {
    try {
      if (fs.existsSync(p)) return p
    } catch {
      /* 查不了就当不存在 */
    }
  }
  return list.length > 0 ? list[0] : ''
}

/** 池文件默认位置：`$DSH_HOME/vitality/收录池.json`，可被 config.poolPath 覆盖。 */
export function resolvePoolPath(env = process.env) {
  return pickExisting([path.join(vitalityDir(env), '收录池.json')])
}

export const DEFAULT_POOL_PATH = resolvePoolPath()

/** 空位档的排序权重：空位最该看，有主最不必看。 */
export const VACANCY_ORDER = { 空位: 0, 半空: 1, 有主: 2 }

/** 池文件的字段契约（写进 payload 供前端/验收对照）。 */
export const POOL_CONTRACT = {
  schemaVersion: 1,
  required: ['items'],
  topLevel: ['schemaVersion', 'generatedAt', 'counts', 'items'],
  itemFields: ['name', 'version', 'domain', 'vacancy', 'installed', 'installable', 'oneLiner', 'witness', 'provenance', 'unknown'],
}

function textOrNull(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * 取文件状态 —— 永不抛。符号链接 / 目录 / 不存在的路径都要能说清楚。
 * @param {string} poolPath
 */
export async function statPoolFile(poolPath) {
  const { promises: fsp } = await import('node:fs')
  const empty = { exists: false, isDir: false, size: null, mtimeMs: null }
  try {
    const stat = await fsp.stat(poolPath)
    if (stat.isDirectory()) return { exists: true, isDir: true, size: null, mtimeMs: null }
    return { exists: true, isDir: false, size: stat.size, mtimeMs: stat.mtimeMs }
  } catch {
    return empty
  }
}

/**
 * 把一条池记录归一成前端可直接渲染的形状。
 * `installable` 三态原样保留：true / false / null（null = 未测，**不许**当成 false）。
 */
export function normalizePoolItem(raw, index) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const name = textOrNull(raw.name)
  if (name === null) return null

  const installed = raw.installed === true
  const installable = raw.installable === true ? true : raw.installable === false ? false : null
  const vacancy = textOrNull(raw.vacancy)

  return {
    index,
    name,
    version: textOrNull(raw.version),
    domain: textOrNull(raw.domain),
    vacancy,
    vacancyRank: Object.prototype.hasOwnProperty.call(VACANCY_ORDER, vacancy) ? VACANCY_ORDER[vacancy] : 9,
    installed,
    installable,
    installableState: installable === true ? 'yes' : installable === false ? 'no' : 'unknown',
    oneLiner: textOrNull(raw.oneLiner),
    witness: textOrNull(raw.witness),
    provenance: textOrNull(raw.provenance),
    unknown: raw.unknown && typeof raw.unknown === 'object' ? raw.unknown : null,
    sortKey: [Object.prototype.hasOwnProperty.call(VACANCY_ORDER, vacancy) ? VACANCY_ORDER[vacancy] : 9, installed ? 0 : 1, name.toLowerCase()],
  }
}

/** 排序：空位 > 半空 > 有主；同档已装 > 未装；再按名字。 */
export function comparePoolItems(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a.sortKey[i] < b.sortKey[i]) return -1
    if (a.sortKey[i] > b.sortKey[i]) return 1
  }
  return 0
}

/** 由逐条数据重数一份 counts —— 只用来**和文件对比**，不拿去覆盖。 */
function recount(items) {
  const byVacancy = { 空位: 0, 半空: 0, 有主: 0 }
  const installable = { true: 0, false: 0, null: 0 }
  const byDomain = {}
  let installed = 0
  for (const item of items) {
    if (item.installed) installed += 1
    if (item.vacancy !== null && Object.prototype.hasOwnProperty.call(byVacancy, item.vacancy)) byVacancy[item.vacancy] += 1
    installable[item.installable === true ? 'true' : item.installable === false ? 'false' : 'null'] += 1
    const domain = item.domain === null ? 'unknown' : item.domain
    byDomain[domain] = (byDomain[domain] || 0) + 1
  }
  return { total: items.length, installed, byVacancy, installable, byDomain }
}

/**
 * 读池文件并归一。永不抛。
 * @param {{poolPath: string, maxBytes?: number}} options
 */
export async function loadPool(options) {
  const startedAt = Date.now()
  const poolPath = String(options.poolPath)
  const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? Number(options.maxBytes) : 16 * 1024 * 1024
  const { promises: fsp } = await import('node:fs')

  const file = await statPoolFile(poolPath)
  const base = {
    dataPath: poolPath,
    contract: POOL_CONTRACT,
    file: { exists: file.exists, size: file.size, mtimeMs: file.mtimeMs },
    generatedAt: null,
    counts: null,
    items: [],
    labels: null,
    warnings: [],
  }

  if (!file.exists) {
    return Object.assign(base, {
      status: 'missing',
      reason: `收录池文件不存在：${poolPath}`,
      hint: '池子由外部工具生成（把 `poolPath` 指向收录池 JSON）；不影响已装插件那一块。',
      elapsedMs: Date.now() - startedAt,
    })
  }

  if (file.isDir) {
    return Object.assign(base, {
      status: 'invalid',
      reason: `收录池路径是个目录，不是 JSON 文件：${poolPath}`,
      hint: '把 poolPath 指向具体的 .json 文件。',
      elapsedMs: Date.now() - startedAt,
    })
  }

  if (typeof file.size === 'number' && file.size > maxBytes) {
    return Object.assign(base, {
      status: 'too-large',
      reason: `收录池文件 ${file.size} 字节，超过上限 ${maxBytes} 字节`,
      hint: '要么调大 maxBytes，要么让生成侧精简字段。',
      elapsedMs: Date.now() - startedAt,
    })
  }

  let text
  try {
    text = await fsp.readFile(poolPath, 'utf8')
  } catch (error) {
    return Object.assign(base, {
      status: 'unreadable',
      reason: `收录池文件读不出来：${String(error && error.message ? error.message : error).slice(0, 300)}`,
      hint: '检查文件权限，或文件是否正被另一个进程独占。',
      elapsedMs: Date.now() - startedAt,
    })
  }

  if (text.trim() === '') {
    return Object.assign(base, {
      status: 'invalid',
      reason: `收录池文件是空的（0 个有效字符）：${poolPath}`,
      hint: '文件可能只写了一半，稍后重新生成。',
      elapsedMs: Date.now() - startedAt,
    })
  }

  let doc
  try {
    doc = JSON.parse(text)
  } catch (error) {
    return Object.assign(base, {
      status: 'invalid',
      reason: `收录池 JSON 解析失败：${String(error && error.message ? error.message : error).slice(0, 300)}`,
      hint: '文件可能正在被写；本插件每次请求都会重读，稍后再试即可。',
      elapsedMs: Date.now() - startedAt,
    })
  }

  const rawItems = Array.isArray(doc) ? doc : Array.isArray(doc.items) ? doc.items : null
  if (rawItems === null) {
    return Object.assign(base, {
      status: 'invalid',
      reason: `收录池既不是数组，也没有 items[] 数组（顶层键：${Object.keys(doc || {}).slice(0, 12).join(', ')}）`,
      hint: '确认生成侧写的是 { items: [...] } 结构。',
      elapsedMs: Date.now() - startedAt,
    })
  }

  const warnings = []
  const items = []
  for (let i = 0; i < rawItems.length; i += 1) {
    const normalized = normalizePoolItem(rawItems[i], i)
    if (normalized === null) {
      warnings.push(`第 ${i + 1} 条没有 name，已跳过`)
      continue
    }
    items.push(normalized)
  }
  items.sort(comparePoolItems)

  const fileCounts = doc.counts && typeof doc.counts === 'object' ? doc.counts : null
  const mine = recount(items)
  if (fileCounts !== null) {
    if (Number.isFinite(fileCounts.total) && fileCounts.total !== mine.total) {
      warnings.push(`counts.total=${fileCounts.total} 与逐条重数 ${mine.total} 不一致；以文件为准`)
    }
    if (Number.isFinite(fileCounts.installed) && fileCounts.installed !== mine.installed) {
      warnings.push(`counts.installed=${fileCounts.installed} 与逐条重数 ${mine.installed} 不一致；以文件为准`)
    }
  } else {
    warnings.push('文件没有 counts 块，已按逐条重数补一份（仅供对照）')
  }

  return Object.assign(base, {
    status: 'ok',
    reason: null,
    hint: null,
    generatedAt: textOrNull(doc.generatedAt),
    counts: fileCounts || {
      total: mine.total,
      installed: mine.installed,
      byVacancy: mine.byVacancy,
      installable: { true: mine.installable.true, false: mine.installable.false, null: mine.installable.null },
      byDomain: mine.byDomain,
    },
    items,
    /* 芯片/行文案由生成侧给：下一轮 scout 改「空位/半空/有主」的含义时，只改数据不改代码。
     * 形状不设死：扁平 {空位:'…'} 与嵌套 {vacancy:{空位:'…'}} 都行，读不到就由前端回退到词典。 */
    labels: doc.labels && typeof doc.labels === 'object' ? doc.labels : null,
    /* chipOrder：生成侧声明「芯片有哪些、按什么顺序」。必须原样透传——
     * 漏掉它就等于把权威留在文件里、让界面自己从 labels 猜。实测过这个坑：
     * 同一个 v4.2 文件，直读文件得 6 枚、走接口得 7 枚（labels 里还多一个 unknown）。 */
    chipOrder: Array.isArray(doc.chipOrder) ? doc.chipOrder.filter((key) => typeof key === 'string' && key !== '') : null,
    warnings,
    elapsedMs: Date.now() - startedAt,
  })
}

/**
 * 面板用的摘要块（只做投影，不参与判定）。
 * @param {Awaited<ReturnType<typeof loadPool>>} pool
 */
export function poolSummary(pool) {
  const counts = pool && pool.counts && typeof pool.counts === 'object' ? pool.counts : null
  const byVacancy = counts && counts.byVacancy && typeof counts.byVacancy === 'object' ? counts.byVacancy : null
  const installable = counts && counts.installable && typeof counts.installable === 'object' ? counts.installable : {}
  const num = (value) => (Number.isFinite(value) ? Number(value) : 0)
  const bucketOf = (key) => {
    if (!counts) return null
    if (Number.isFinite(counts[key])) return Number(counts[key])
    const buckets = [counts.byIncumbency, counts.byBucket]
    for (const bucket of buckets) {
      if (bucket && typeof bucket === 'object' && Number.isFinite(bucket[key])) return Number(bucket[key])
    }
    return null
  }
  /* v4 起「空位/半空/有主」退役（全市场 supply=0 的位为 0 个）：
   * 形状保留是为了旧代码不崩，值填 null 而不是 0 —— 0 说「没有」，null 说「不再适用」。
   * 有 byVacancy 的旧池子（v3）仍然给数字，因为它那时确实在讲这件事。 */
  const vacancy = byVacancy
    ? { 空位: num(byVacancy.空位), 半空: num(byVacancy.半空), 有主: num(byVacancy.有主) }
    : { 空位: null, 半空: null, 有主: null }
  const incumbency = {
    dominant: num(bucketOf('dominant')),
    fragmented: num(bucketOf('fragmented')),
    thin: num(bucketOf('thin')),
    none: num(bucketOf('none')),
    unknown: num(bucketOf('unknown')),
  }
  const summary = {
    status: pool ? pool.status : 'missing',
    total: num(counts && counts.total),
    installed: num(counts && counts.installed),
    vacancy,
    incumbency,
    installable: {
      yes: num(installable.true),
      no: num(installable.false),
      unknown: num(installable.null),
    },
  }
  if (!byVacancy) {
    summary.vacancyDeprecated = 'v4 起改用 incumbency；「空位」一词已退役（全市场 supply=0 的位为 0 个）'
  }
  return summary
}
