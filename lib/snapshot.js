/**
 * dsh-plugin-vitality · Host 半边 / 数据层
 *
 * 只做一件事：把 `插件体检.json`（契约见
 * 外部产物（路径由 `config.dataPath` 或 `$DSH_HOME/vitality/插件体检.json` 决定））读进来、校验、归一化成面板视图模型。
 *
 * 三条硬约束（对应任务边界）：
 *   1. **路径可移植**：`DEFAULT_DATA_PATH` 由 `$DSH_HOME/vitality/插件体检.json` 解析而来（`DSH_HOME` 缺省 `~/.dsh`），
 *      想换路径仍只能通过 config.dataPath；只在模块加载时解析一次，不随调用漂移，行为依然可预测。
 *   2. **永不抛**：文件缺失 / 空 / 半截（正在被写）/ 不是 JSON / 契约不符，全部
 *      映射成一个 status + 中文 reason + hint，交给面板画成降级卡片。
 *   3. **不编数据**：契约里没有的字段一律给 null，缺 tier 就是 `null`（面板单列
 *      「未分层」），绝不按用量自己猜一个层出来 —— 分层定义归 frontdesk-layer。
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** 可移植目录：$DSH_HOME/vitality（DSH_HOME 缺省 ~/.dsh）。别人装本插件时数据放这里。 */
export function vitalityDir(env = process.env) {
  const home = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME : path.join(os.homedir(), '.dsh')
  return path.join(home, 'vitality')
}

/** 纯查存：按顺序取第一个存在的候选；全不存在就返回第一个候选（报错里是合理路径，不是开发机路径）。 */
export function pickExisting(candidates) {
  const list = (candidates || []).filter((p) => typeof p === 'string' && p !== '')
  for (const p of list) {
    try {
      if (fs.existsSync(p)) return p
    } catch {
      /* 查不了就当不存在，继续下一个候选 */
    }
  }
  return list.length > 0 ? list[0] : ''
}

/** 契约文件缺省路径：`$DSH_HOME/vitality/插件体检.json`，可被 config.dataPath 覆盖。 */
export function resolveDataPath(env = process.env) {
  return pickExisting([path.join(vitalityDir(env), '插件体检.json')])
}

export const DEFAULT_DATA_PATH = resolveDataPath()

/** 五档分层。语义由 frontdesk-layer 定，这里只提供展示顺序与中文兜底文案。 */
export const TIERS = [
  { key: 'high', label: '高频' },
  { key: 'mid', label: '中频' },
  { key: 'low', label: '低频' },
  { key: 'dormant', label: '濒危' },
  { key: 'extinct', label: '灭绝' },
]

const TIER_KEYS = new Set(TIERS.map((tier) => tier.key))

/**
 * 七组（frontdesk-layer 的 hub_group）：频次分层是第 1 层，分类归组是第 2 层。
 *
 * - **组序写死**，（不按 count 动态排，避免刷新时顺序跳动）：
 *   日常工具 → 场景工具 → 界面与观感 → 能力扩展 → 开发与运维 → 连接与提醒 → 插件管家。
 * - **映射表不在这里**：`market_category → hub_group` 只有一份真相，即
 *   分组映射 CSV，运行时按 config.groupMapPath 现查，避免两份漂移。
 * - 这里只有「组的元信息」（key / 中文名 / 组序），与 CSV 里的中文名对齐。
 */
export const HUB_GROUPS = [
  { key: 'tools', label: '日常工具', order: 1 },
  { key: 'scene', label: '场景工具', order: 2 },
  { key: 'ui', label: '界面与观感', order: 3 },
  { key: 'capability', label: '能力扩展', order: 4 },
  { key: 'dev', label: '开发与运维', order: 5 },
  { key: 'connect', label: '连接与提醒', order: 6 },
  { key: 'market', label: '插件管家', order: 7 },
]

const GROUP_BY_LABEL = new Map(HUB_GROUPS.map((group) => [group.label, group]))

/** 分类映射 CSV 缺省路径：`$DSH_HOME/vitality/分类映射.csv`，可被 config.groupMapPath 覆盖。 */
export function resolveGroupMapPath(env = process.env) {
  return pickExisting([path.join(vitalityDir(env), '分类映射.csv')])
}

export const DEFAULT_GROUP_MAP_PATH = resolveGroupMapPath()

/** 市场快照缺省路径：`$DSH_HOME/vitality/市场-9305.json`；只用来给 9305 这个分母找出处，以及算每组的市场体量。 */
export function resolveMarketPath(env = process.env) {
  return pickExisting([path.join(vitalityDir(env), '市场-9305.json')])
}

export const DEFAULT_MARKET_PATH = resolveMarketPath()

/**
 * 市场清单的出处 URL（由本机环境采集）：9305 这个分母从哪拉来的。
 * 这是唯一一处写死的「出处」，与 DEFAULT_MARKET_PATH 一起构成本插件全部的外部约定。
 */
export const MARKET_SOURCE_URL = 'https://awesome-dsh-plugin.com/plugins.json'


/**
 * 契约摘要：缺数据时面板把它画出来，人一眼能看出「该长什么样」。
 *
 * v2 优先、v1 回退 —— 解析器一直双认（`items[]` 或 `installed[]`），这里也必须双写，
 * 否则下一个读源码的人会以为 v2 不合法（gatekeeper 点名过这条）。
 */
export const CONTRACT = {
  schemaVersion: 2,
  /** 两条记录数组任一存在即可：v2 叫 items[]，v1 叫 installed[]。 */
  required: ['items | installed'],
  topLevel: ['schemaVersion', 'generatedAt', 'items', 'groups', 'stats', '(v1: installed, market)'],
  itemFields: [
    'name', 'npm', 'owner', 'installedVersion', 'latestVersion', 'outdated', 'category', 'stars',
    'downloads', 'npmModified', 'daysSinceUpdate', 'usageCount', 'lastUsed',
    'fiberPhase', 'loadError', 'enabled', 'tier', 'score', 'scoreParts', 'reasons',
  ],
  /** 本插件派生的字段（数据文件里没有），界面上会标明「本插件算的」。 */
  derivedFields: ['hubGroup', 'flags', 'health', 'healthRank', 'sortKey'],
  /** v2 契约里新增、当前数据文件还没给的字段：给了就用，没给就是 null，不猜。 */
  pendingV2Fields: ['usageDays_30d', 'versionsPerMonthStable', 'homology_key', 'state', 'null_reason'],
}

const DAY_MS = 86400000

/* ───────────────────────────── 取值小工具 ───────────────────────────── */

function textOrNull(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function numOrNull(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function boolOf(value) {
  if (value === true) return true
  if (value === false) return false
  return null
}

/** ISO 时间串 → 毫秒；非法给 null。 */
function msOf(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value !== 'string' || value.trim() === '') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

function tierOf(value) {
  const key = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return TIER_KEYS.has(key) ? key : null
}

/* ───────────────────────────── 文件探测 ───────────────────────────── */

/**
 * 探测数据文件。返回一个**从不抛**的描述对象。
 * @param {string} dataPath
 */
export async function statDataFile(dataPath) {
  const info = {
    path: dataPath,
    exists: false,
    missing: false,
    unreadable: false,
    isDir: false,
    size: null,
    mtimeMs: null,
    error: null,
  }
  try {
    const stat = await fsp.stat(dataPath)
    info.exists = true
    info.isDir = stat.isDirectory()
    info.size = stat.isFile() ? stat.size : null
    info.mtimeMs = Number(stat.mtimeMs) || null
  } catch (error) {
    const code = error && error.code ? String(error.code) : ''
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      info.missing = true
    } else {
      info.unreadable = true
      info.error = code || (error && error.message ? String(error.message) : '未知错误')
    }
  }
  return info
}

/* ───────────────────────────── 归一化 ───────────────────────────── */

/**
 * 把契约里的一条记录归一化成面板行。
 * @returns {{item: object|null, problem: string|null}}
 */
function normalizeItem(raw, staleDays, now) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { item: null, problem: '记录不是对象' }
  }
  const name = textOrNull(raw.name)
  if (name === null) return { item: null, problem: '记录缺少 name' }

  const installedVersion = textOrNull(raw.installedVersion)
  const latestVersion = textOrNull(raw.latestVersion)

  const outdatedFlag = boolOf(raw.outdated)
  const outdated = outdatedFlag === null
    ? Boolean(installedVersion && latestVersion && installedVersion !== latestVersion)
    : outdatedFlag

  const npmModifiedMs = msOf(raw.npmModified)
  let daysSinceUpdate = numOrNull(raw.daysSinceUpdate)
  if (daysSinceUpdate === null && npmModifiedMs !== null) {
    daysSinceUpdate = Math.max(0, Math.floor((now - npmModifiedMs) / DAY_MS))
  }
  if (daysSinceUpdate !== null && daysSinceUpdate < 0) daysSinceUpdate = 0

  const fiberPhase = textOrNull(raw.fiberPhase)
  const loadErrorFlag = boolOf(raw.loadError)
  const loadError = loadErrorFlag === true
  const enabledFlag = boolOf(raw.enabled)
  const enabled = enabledFlag === null ? null : enabledFlag === true
  const disabled = enabled === false
  const tier = tierOf(raw.tier)

  const usageCount = numOrNull(raw.usageCount)
  const score = numOrNull(raw.score)
  const lastUsedMs = msOf(raw.lastUsed)

  /** 分数分项（scoreParts）：tier 是怎么来的，就靠这五项数出来，面板上摊开给人看。 */
  const scoreParts = raw.scoreParts !== null && typeof raw.scoreParts === 'object' && !Array.isArray(raw.scoreParts)
    ? {
        usage: numOrNull(raw.scoreParts.usage),
        freshness: numOrNull(raw.scoreParts.freshness),
        maintenance: numOrNull(raw.scoreParts.maintenance),
        health: numOrNull(raw.scoreParts.health),
        marketPrestige: numOrNull(raw.scoreParts.marketPrestige),
      }
    : null

  const flags = {
    failed: fiberPhase === 'failed' || loadError,
    outdated: outdated === true,
    disabled,
    versionBehind: Boolean(installedVersion && latestVersion && installedVersion !== latestVersion),
    stale: daysSinceUpdate !== null && daysSinceUpdate >= staleDays,
  }

  /* 一个插件可以同时「被禁用」和「有新版本」。牌子上更该说的是「它根本没开」——
     禁用是用户自己的决定，更新提示在禁用项上没有意义。所以 disabled 排在 outdated 前面。 */
  let health = 'ok'
  if (flags.failed) health = 'failed'
  else if (flags.disabled) health = 'disabled'
  else if (flags.outdated) health = 'outdated'
  else if (flags.stale) health = 'stale'

  const healthRank = health === 'failed'
    ? 0
    : health === 'disabled'
      ? 1
      : health === 'outdated'
        ? 2
        : health === 'stale'
          ? 3
          : 4

  /**
   * reasons：v1 是字符串机器码（`outdated` / `usage_unknown`），v2 是
   * `{code, text, evidence}`。统一归一成对象 —— 界面上只显示 text，
   * code 只进 tooltip，**绝不让 snake_case 漏到界面上**。
   */
  const reasons = []
  if (Array.isArray(raw.reasons)) {
    for (const entry of raw.reasons.slice(0, 12)) {
      if (typeof entry === 'string' && entry.trim() !== '') {
        reasons.push({ code: entry.trim(), text: null, evidence: null })
        continue
      }
      if (entry !== null && typeof entry === 'object' && typeof entry.code === 'string') {
        reasons.push({
          code: entry.code,
          text: textOrNull(entry.text),
          evidence: textOrNull(entry.evidence),
        })
      }
    }
  }
  if (flags.failed && reasons.length === 0) {
    reasons.push({
      code: loadError ? 'load_error' : 'fiber_failed',
      text: loadError ? 'loadError 为真：加载失败' : 'fiberPhase=failed：装载失败',
      evidence: null,
    })
  }

  /** v2 的 state 是数据侧的健康状态机；没有就 null，不自己编。 */
  const state = textOrNull(raw.state)

  /** hubGroup：v2 给中文字符串；兼容层/镜像可能给 {key,label,order} 对象。两种都收，
      没给就留空，交给 host 侧的 CSV 兜底 —— client 永远不做映射。 */
  const rawGroupLabel = textOrNull(raw.hubGroup)
  const rawGroupObj = raw.hubGroup !== null && typeof raw.hubGroup === 'object' ? raw.hubGroup : null
  const rawGroup = rawGroupObj !== null
    ? (GROUP_BY_LABEL.get(textOrNull(rawGroupObj.label)) || null)
    : (rawGroupLabel === null ? null : GROUP_BY_LABEL.get(rawGroupLabel))

  return {
    item: {
      name,
      /** 市场数据的 join 主键：9305 条里 name 只有 8521 个唯一值，重名必须靠 npm 包名。 */
      npm: textOrNull(raw.npm),
      owner: textOrNull(raw.owner),
      installedVersion,
      latestVersion,
      outdated: outdated === true,
      category: textOrNull(raw.category),
      stars: numOrNull(raw.stars),
      downloads: numOrNull(raw.downloads),
      npmModifiedMs,
      daysSinceUpdate,
      usageCount,
      lastUsedMs,
      fiberPhase,
      loadError,
      enabled,
      tier,
      /** v2 的健康状态机（active/neutral/unknown/needs_repair/heritage），数据侧算的。 */
      state,
      score,
      scoreParts,
      reasons,
      /** 七组归组结果：数据文件自带（v2）或 host 侧查 CSV 得出（v1）；client 不做任何映射。 */
      hubGroup: rawGroup === null || rawGroup === undefined
        ? null
        : { key: rawGroup.key, label: rawGroup.label, order: rawGroup.order },
      /** v2 的额外证据字段：给了就透传，没给就是 null。 */
      usageCount30d: numOrNull(raw.usageCount_30d),
      versionsPerMonthStable: numOrNull(raw.versionsPerMonthStable),
      daysSinceCreated: numOrNull(raw.daysSinceCreated),
      passiveRatio: numOrNull(raw.passiveRatio),
      usageSource: textOrNull(raw.usageSource),
      homologyKey: textOrNull(raw.homology_key),
      hasReplacement: boolOf(raw.hasReplacement),
      supersededBy: textOrNull(raw.supersededBy),
      inMarket: boolOf(raw.inMarket),
      evidenceGrade: textOrNull(raw.evidenceGrade),
      flags,
      health,
      healthRank,
      sortKey: healthRank * 1000000 - Math.min(999999, usageCount === null ? 0 : usageCount),
    },
    problem: tier === null ? 'tier 缺失或不在五档内' : null,
  }
}

/* ───────────────────── 七组归组 + 市场出处 ───────────────────── */

/**
 * 读分类映射 CSV（`market_category,hub_group`）。
 * 映射只有一份真相：CSV。这里**不内置任何 category→组 的兜底表** ——
 * 改了方案就改 CSV，插件不用重装。
 */
async function readGroupMap(groupMapPath) {
  const result = { map: new Map(), ok: false, categories: 0, error: null }
  try {
    const text = await fsp.readFile(groupMapPath, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed === '' || trimmed.startsWith('#')) continue
      const cells = trimmed.split(',')
      if (cells.length < 2) continue
      const category = cells[0].trim()
      const label = cells[1].trim()
      if (category === '' || label === '') continue
      if (category.toLowerCase() === 'market_category') continue
      if (!GROUP_BY_LABEL.has(label)) continue
      result.map.set(category, label)
    }
    result.ok = true
    result.categories = result.map.size
  } catch (error) {
    result.error = error
  }
  return result
}

/**
 * 读市场快照，只取三样东西：9305 这个分母的**出处**（source/url/updated）、
 * 每组的市场体量（marketCount）、以及文件自身的 mtime（证明读的是哪一份）。
 */
async function readMarket(marketPath, maxBytes) {
  const result = { data: null, error: null }
  try {
    const stat = await statDataFile(marketPath)
    if (stat.missing) return { data: null, error: new Error(`市场快照不存在：${marketPath}`) }
    if (stat.unreadable) return { data: null, error: new Error(`市场快照读不了：${marketPath}`) }
    if (stat.isDir) return { data: null, error: new Error(`市场快照路径是目录：${marketPath}`) }
    if (typeof stat.size === 'number' && stat.size > maxBytes) {
      return { data: null, error: new Error(`市场快照 ${stat.size} 字节，超过读取上限`) }
    }
    const doc = JSON.parse(await fsp.readFile(marketPath, 'utf8'))
    const plugins = Array.isArray(doc.plugins) ? doc.plugins : []
    const byCategory = Object.create(null)
    for (const plugin of plugins) {
      const category = plugin !== null && typeof plugin === 'object' ? textOrNull(plugin.category) : null
      if (category === null) continue
      byCategory[category] = (byCategory[category] || 0) + 1
    }
    result.data = {
      total: numOrNull(doc.count) !== null ? numOrNull(doc.count) : plugins.length,
      source: textOrNull(doc.source),
      url: textOrNull(doc.url),
      updated: textOrNull(doc.updated),
      byCategory,
      file: { exists: true, size: stat.size, mtimeMs: stat.mtimeMs },
    }
  } catch (error) {
    result.error = error
  }
  return result
}

/** 把逐条 item 归到七组里，并给每组算 count / marketCount / byTier。 */
function buildGroups(items, groupMap, market) {
  const buckets = new Map()
  for (const group of HUB_GROUPS) {
    buckets.set(group.key, {
      key: group.key,
      label: group.label,
      order: group.order,
      count: 0,
      marketCount: 0,
      byTier: { high: 0, mid: 0, low: 0, dormant: 0, extinct: 0 },
      unclassified: 0,
    })
  }

  let ungrouped = 0
  for (const item of items) {
    /* 数据文件已经归好组的（v2 的 item.hubGroup）优先，CSV 只给没归组的兜底 ——
       category 为空的记录不代表「没人管」，生产者可能按名字规则的把它归了组。 */
    let group = null
    if (item.hubGroup !== null) {
      const known = GROUP_BY_LABEL.get(item.hubGroup.label)
      if (known !== undefined) {
        group = known
        item.hubGroup = { key: known.key, label: known.label, order: known.order }
      }
    }
    if (group === null && item.category !== null) {
      const label = groupMap.map.get(item.category.toLowerCase())
      const mapped = label === undefined ? undefined : GROUP_BY_LABEL.get(label)
      if (mapped !== undefined) {
        group = mapped
        item.hubGroup = { key: mapped.key, label: mapped.label, order: mapped.order }
      }
    }
    if (group === null) {
      item.hubGroup = null
      ungrouped += 1
      continue
    }
    const bucket = buckets.get(group.key)
    bucket.count += 1
    if (item.tier === null) bucket.unclassified += 1
    else bucket.byTier[item.tier] += 1
  }

  if (market !== null) {
    for (const category of Object.keys(market.byCategory)) {
      const label = groupMap.map.get(category.toLowerCase())
      const group = label === undefined ? undefined : GROUP_BY_LABEL.get(label)
      if (group === undefined) continue
      buckets.get(group.key).marketCount += market.byCategory[category]
    }
  }

  const groups = [...buckets.values()].sort((a, b) => a.order - b.order)
  return { groups, ungrouped }
}

/* ───────────────────────────── 主入口 ───────────────────────────── */

/**
 * 读并归一化数据文件。**从不抛异常**，任何问题都变成 status/reason/hint。
 *
 * @param {object} options
 * @param {string} options.dataPath
 * @param {number} [options.staleDays]
 * @param {number} [options.maxBytes]
 * @param {number} [options.now]
 * @returns {Promise<object>} payload
 */
export async function loadSnapshot(options) {
  const dataPath = typeof options.dataPath === 'string' && options.dataPath.trim() !== ''
    ? options.dataPath
    : DEFAULT_DATA_PATH
  const staleDays = Number.isFinite(options.staleDays) && options.staleDays >= 0 ? options.staleDays : 30
  const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : 16 * 1024 * 1024
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const groupMapPath = typeof options.groupMapPath === 'string' && options.groupMapPath.trim() !== ''
    ? options.groupMapPath
    : DEFAULT_GROUP_MAP_PATH
  const marketPath = typeof options.marketPath === 'string' && options.marketPath.trim() !== ''
    ? options.marketPath
    : DEFAULT_MARKET_PATH
  const startedAt = Date.now()

  const base = {
    status: 'ok',
    reason: null,
    hint: null,
    dataPath,
    dataPathPosix: dataPath.replace(/\\/g, '/'),
    contract: CONTRACT,
    staleDays,
    readAt: new Date(now).toISOString(),
    readAtMs: now,
    elapsedMs: 0,
    file: { exists: false, size: null, mtimeMs: null },
    schemaVersion: null,
    generatedAt: null,
    generatedAtMs: null,
    generator: null,
    dataWindow: null,
    denominators: null,
    sources: null,
    declaredMismatch: [],
    market: { source: null, updated: null, total: null, url: null, file: null },
    marketPath,
    groupMapPath,
    groupMap: { ok: false, categories: 0, error: null },
    declaredStats: null,
    stats: { installed: 0, healthy: 0, outdated: 0, failed: 0, disabled: 0, stale: 0, unclassified: 0 },
    /** 七组（hub_group）：分类归组，第 2 层视角。 */
    groups: [],
    /** 五档（tier）：频次分层，第 1 层视角。 */
    tiers: TIERS.map((tier) => ({ tier: tier.key, label: tier.label, count: 0 })),
    ungrouped: 0,
    unclassified: 0,
    items: [],
    warnings: [],
  }

  const finish = (payload) => {
    payload.elapsedMs = Date.now() - startedAt
    return payload
  }

  /* ① 探测 */
  const stat = await statDataFile(dataPath)
  base.file = { exists: stat.exists, size: stat.size, mtimeMs: stat.mtimeMs }

  if (stat.missing) {
    return finish({
      ...base,
      status: 'missing',
      reason: `体检数据文件不存在：${dataPath}`,
      hint: '把 dataPath 指向体检数据文件（JSON）；可参考 README 的「数据文件从哪来」一节。',
    })
  }
  if (stat.unreadable) {
    return finish({
      ...base,
      status: 'unreadable',
      reason: `体检数据文件读不了（${stat.error}）：${dataPath}`,
      hint: '检查该路径的 ACL / 是否被别的进程独占；本插件只读，不会尝试修复权限。',
    })
  }
  if (stat.isDir) {
    return finish({
      ...base,
      status: 'invalid',
      reason: `配置指向的是一个目录，不是 JSON 文件：${dataPath}`,
      hint: '把 dataPath 指向目录里的 `插件体检.json`。',
    })
  }
  if (typeof stat.size === 'number' && stat.size > maxBytes) {
    return finish({
      ...base,
      status: 'too-large',
      reason: `体检数据文件 ${stat.size} 字节，超过读取上限 ${maxBytes} 字节`,
      hint: '这份文件本该只有几百 KB（275 条记录量级），大得离谱多半是抓错文件了。',
    })
  }

  /* ② 读文本（解析失败时若 mtime 变了就重读一次：对抗「正在被写」） */
  let text = null
  let readError = null
  let lastMtime = stat.mtimeMs
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      text = await fsp.readFile(dataPath, 'utf8')
      readError = null
    } catch (error) {
      text = null
      readError = error
    }
    if (readError === null) {
      // 读到内容就试着解析；解析失败且文件在此期间被改写，就再来一轮
      if (text.trim() === '') break
      try {
        JSON.parse(text)
      } catch {
        const again = await statDataFile(dataPath)
        if (again.mtimeMs !== lastMtime) {
          lastMtime = again.mtimeMs
          base.warnings.push('读取期间文件被改写，已自动重读一次')
          continue
        }
      }
      break
    }
    const again = await statDataFile(dataPath)
    if (again.mtimeMs !== lastMtime) {
      lastMtime = again.mtimeMs
      continue
    }
    break
  }

  if (readError !== null) {
    const code = readError && readError.code ? String(readError.code) : 'READ_FAILED'
    return finish({
      ...base,
      status: 'unreadable',
      reason: `读文件失败（${code}）：${String(readError && readError.message ? readError.message : readError)}`,
      hint: '文件可能在写入中途被杀掉，稍后点「重新读取」再试。',
    })
  }
  if (typeof text !== 'string' || text.trim() === '') {
    return finish({
      ...base,
      status: 'invalid',
      reason: `体检数据文件是空的（0 字节或只有空白）：${dataPath}`,
      hint: '多半是写了一半：等建库脚本跑完，再点「重新读取」。',
    })
  }

  /* ③ 解析 */
  let doc
  try {
    doc = JSON.parse(text)
  } catch (error) {
    const message = String(error && error.message ? error.message : error)
    return finish({
      ...base,
      status: 'invalid',
      reason: `不是合法 JSON：${message.slice(0, 240)}`,
      hint: '文件可能被截断。重跑建库脚本，或直接看 `_build.log`。',
    })
  }

  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return finish({
      ...base,
      status: 'invalid',
      reason: 'JSON 顶层不是对象（契约要求 {schemaVersion, generatedAt, market, stats, installed}）',
      hint: '检查建库脚本写出的到底是哪份文件。',
    })
  }

  /* ④ 契约校验（宽进：能读的字段都读，缺的记 warning）
        v2 把卡片数组改名 items[]，v1 叫 installed[] —— 两种都认，
        因为数据文件可能被替换成任一份，面板不该因为版本号不同就白屏。 */
  const schemaVersion = numOrNull(doc.schemaVersion)
  /* 版本不认识 ≠ 文件坏了。数据换了版，用户自己能救（重开面板 / 更新插件）；
     文件写坏了只能等。把可解决的报成不可解决的，是最贵的一种错误信息。 */
  if (schemaVersion !== null && schemaVersion !== 1 && schemaVersion !== 2) {
    return finish({
      ...base,
      status: 'unsupported',
      schemaVersion,
      reason: `数据格式升级了：文件 schemaVersion=${schemaVersion}，本插件只认 v1 / v2`,
      hint: '这不是文件损坏。通常是插件没跟上数据更新 —— 关掉这个 tab 再从 `+` 重新打开试试；还不行就更新插件。数据文件本身是合法的。',
    })
  }
  if (schemaVersion === null && doc.installed === undefined && doc.items === undefined) {
    base.warnings.push('文件里既没有 schemaVersion，也没有 items/installed —— 无法判断是不是本契约的文件')
  }
  const rawList = Array.isArray(doc.items) ? doc.items : doc.installed
  if (!Array.isArray(rawList)) {
    const seen = doc.items === undefined ? (doc.installed === undefined ? '两个都没有' : '只有 installed 但不是数组') : 'items 不是数组'
    return finish({
      ...base,
      status: 'invalid',
      schemaVersion,
      /* 版本认得、文件能 parse，却找不到卡片数组 —— 这才真是「写到一半」或「写错文件」。 */
      reason: doc.items === undefined && doc.installed === undefined
        ? `schemaVersion=${schemaVersion === null ? '缺失' : schemaVersion}，但既没有 v2 的 items[] 也没有 v1 的 installed[] —— 文件可能只写了一半`
        : `卡片数组不可用：${seen}`,
      hint: `期望形状：${JSON.stringify(CONTRACT.topLevel)}，其中 items[]（v2）/ installed[]（v1）至少要有 name。`,
    })
  }

  const generatedAtMs = msOf(doc.generatedAt)
  const market = doc.market !== null && typeof doc.market === 'object' ? doc.market : {}
  const declaredStats = doc.stats !== null && typeof doc.stats === 'object' ? doc.stats : null
  const sources = doc.sources !== null && typeof doc.sources === 'object' ? doc.sources : {}
  const denominators = doc.denominators !== null && typeof doc.denominators === 'object' ? doc.denominators : {}
  const marketSnapshot = sources.marketSnapshot !== null && typeof sources.marketSnapshot === 'object' ? sources.marketSnapshot : null

  base.schemaVersion = schemaVersion
  base.generatedAt = textOrNull(doc.generatedAt)
  base.generatedAtMs = generatedAtMs
  base.generator = textOrNull(doc.generator)
  base.dataWindow = doc.dataWindow !== null && typeof doc.dataWindow === 'object' ? doc.dataWindow : null
  base.denominators = denominators
  base.sources = sources
  base.declaredMismatch = Array.isArray(declaredStats === null ? null : declaredStats.mismatch)
    ? declaredStats.mismatch.filter((entry) => typeof entry === 'string')
    : []
  base.market = {
    source: textOrNull(market.source),
    updated: textOrNull(market.updated),
    total: numOrNull(market.total) !== null
      ? numOrNull(market.total)
      : (numOrNull(denominators.marketPlugins) !== null ? numOrNull(denominators.marketPlugins) : numOrNull(marketSnapshot === null ? null : marketSnapshot.count)),
  }
  base.declaredStats = declaredStats === null ? null : {
    installed: numOrNull(declaredStats.installed) !== null ? numOrNull(declaredStats.installed) : numOrNull(declaredStats.total),
    healthy: numOrNull(declaredStats.healthy),
    failed: numOrNull(declaredStats.failed),
    outdated: numOrNull(declaredStats.outdated),
    byTier: declaredStats.byTier !== null && typeof declaredStats.byTier === 'object' ? declaredStats.byTier : null,
    byState: declaredStats.byState !== null && typeof declaredStats.byState === 'object' ? declaredStats.byState : null,
  }

  /* ⑤ 逐条归一化 */
  const items = []
  const tierCounts = { high: 0, mid: 0, low: 0, dormant: 0, extinct: 0 }
  let unclassified = 0
  let skipped = 0
  let tierMissing = 0
  const badNames = []

  for (let index = 0; index < rawList.length; index += 1) {
    const { item, problem } = normalizeItem(rawList[index], staleDays, now)
    if (item === null) {
      skipped += 1
      if (badNames.length < 5) badNames.push(`#${index}: ${problem}`)
      continue
    }
    if (item.tier === null) {
      unclassified += 1
      tierMissing += 1
    } else {
      tierCounts[item.tier] += 1
    }
    items.push(item)
  }

  if (skipped > 0) {
    base.warnings.push(`跳过 ${skipped} 条无法解析的记录（${badNames.join('；')}）`)
  }
  if (tierMissing > 0) {
    base.warnings.push(`${tierMissing} 条记录的 tier 缺失或不在五档内，面板里单列在「未分层」`)
  }
  if (doc.generatedAt !== undefined && doc.generatedAt !== null && generatedAtMs === null) {
    base.warnings.push('generatedAt 不是可解析的 ISO 8601 时间')
  }

  /* ⑥ 排序 + 七组归组 + 市场出处 */
  items.sort((a, b) => {
    if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey
    return a.name.localeCompare(b.name)
  })

  const marketRead = await readMarket(marketPath, maxBytes)
  const marketDoc = marketRead.data
  if (marketRead.error !== null) {
    const message = marketRead.error && marketRead.error.message ? marketRead.error.message : String(marketRead.error)
    base.warnings.push(`市场快照读不出来，9305 的出处与各组市场体量留空：${message}`)
  }

  const groupMapRead = await readGroupMap(groupMapPath)
  base.groupMap = {
    ok: groupMapRead.ok,
    categories: groupMapRead.categories,
    error: groupMapRead.error === null
      ? null
      : (groupMapRead.error && groupMapRead.error.message ? groupMapRead.error.message : String(groupMapRead.error)),
  }
  if (!groupMapRead.ok) {
    base.warnings.push(`分类映射表读不出来，全部插件只能落到「未归组」：${base.groupMap.error}`)
  }

  const { groups, ungrouped: ungroupedByMap } = buildGroups(items, groupMapRead, marketDoc)

  /* 七组以**数据文件自报的 groups[] 为准**（v2 自带 key/label/order/marketCount/byTier/byState）：
     分组定义归 frontdesk-layer / 数据侧，本插件只做校验与兜底，不在插件里另立一套顺序。 */
  let groupsPayload = groups
  let ungrouped = ungroupedByMap
  if (Array.isArray(doc.groups) && doc.groups.length > 0) {
    const fromFile = []
    for (const raw of doc.groups) {
      if (raw === null || typeof raw !== 'object') continue
      const key = textOrNull(raw.key)
      const label = textOrNull(raw.label)
      if (key === null || label === null) continue
      const byTier = raw.byTier !== null && typeof raw.byTier === 'object' ? raw.byTier : {}
      const byState = raw.byState !== null && typeof raw.byState === 'object' ? raw.byState : {}
      fromFile.push({
        key,
        label,
        order: numOrNull(raw.order),
        count: numOrNull(raw.count),
        marketCount: numOrNull(raw.marketCount) !== null
          ? numOrNull(raw.marketCount)
          : (groups.find((group) => group.key === key) || { marketCount: null }).marketCount,
        byTier: {
          high: numOrNull(byTier.high) || 0,
          mid: numOrNull(byTier.mid) || 0,
          low: numOrNull(byTier.low) || 0,
          dormant: numOrNull(byTier.dormant) || 0,
          extinct: numOrNull(byTier.extinct) || 0,
        },
        byState,
        from: 'file',
      })
    }
    if (fromFile.length > 0) {
      groupsPayload = fromFile
        .sort((a, b) => (a.order === null ? 999 : a.order) - (b.order === null ? 999 : b.order))
      /* 文件自带 groups 时，逐条归组以 item.hubGroup 为准（host 侧 CSV 只是兜底） */
      const byLabel = new Map(groupsPayload.map((group) => [group.label, group]))
      let adopted = 0
      for (const item of items) {
        if (item.hubGroup === null) continue
        const known = byLabel.get(item.hubGroup.label)
        if (known !== undefined) item.hubGroup = { key: known.key, label: known.label, order: known.order }
        adopted += 1
      }
      if (adopted === 0) {
        base.warnings.push('数据文件自报了 groups[]，但没有一条 item 带 hubGroup —— 卡片行内分类会显示为空')
      }
    }
  }

  /* 以最终每条的 hubGroup 重算「未归组」：文件自带 groups 时，category 为空但生产者
     已经归好组的记录不该算未归组 —— 未归组是「谁都没管」，不是「category 字段空」。 */
  ungrouped = 0
  for (const item of items) if (item.hubGroup === null) ungrouped += 1
  if (ungrouped > 0) {
    base.warnings.push(`${ungrouped} 条插件的分类为空且不在映射表里，面板里单列在「未归组」`)
  }

  /* 五档同样优先用文件自报的 stats.byTier（它就是分层结果本身），缺了才逐条数。 */
  const tiersPayload = TIERS.map((tier) => {
    const declaredCount = base.declaredStats !== null && base.declaredStats.byTier !== null
      ? numOrNull(base.declaredStats.byTier[tier.key])
      : null
    return { tier: tier.key, label: tier.label, count: declaredCount !== null ? declaredCount : tierCounts[tier.key] }
  })

  /* 市场出处：source 是 9305 这个分母的出处（环境事实.md 记的市场源），
     updated 用市场快照自报的日期；两者都不猜，缺了就是 null。 */
  const declaredMarket = base.market
  base.market = {
    source: MARKET_SOURCE_URL,
    sourceFrom: 'default',
    site: marketDoc === null ? null : marketDoc.url,
    repo: marketDoc === null ? null : marketDoc.source,
    updated: declaredMarket.updated !== null ? declaredMarket.updated : (marketDoc === null ? null : marketDoc.updated),
    total: declaredMarket.total !== null ? declaredMarket.total : (marketDoc === null ? null : marketDoc.total),
    snapshotFile: marketDoc === null ? null : marketDoc.file,
    declaredSnapshot: marketSnapshot,
  }

  /* ⑦ 统计。healthy = 没坏 + 没禁用（lead 裁决）；outdated 已经有自己的卡，不重复扣。 */
  const stats = {
    installed: items.length,
    healthy: 0,
    outdated: 0,
    failed: 0,
    disabled: 0,
    stale: 0,
    unclassified,
    healthyRule: 'installed - failed - disabled',
    byTier: null,
    byState: null,
  }
  for (const item of items) {
    if (item.flags.failed) stats.failed += 1
    if (item.flags.outdated) stats.outdated += 1
    if (item.flags.stale) stats.stale += 1
    if (item.flags.disabled) stats.disabled += 1
  }
  stats.healthy = Math.max(0, stats.installed - stats.failed - stats.disabled)

  /* v2 的健康状态机：active / neutral / unknown / needs_repair / heritage，数据侧算的，原样透传。 */
  const stateCounts = Object.create(null)
  for (const item of items) {
    const key = item.state === null ? 'unknown' : item.state
    stateCounts[key] = (stateCounts[key] || 0) + 1
  }
  stats.byState = stateCounts

  const tierSum = { high: 0, mid: 0, low: 0, dormant: 0, extinct: 0 }
  for (const tier of tiersPayload) tierSum[tier.tier] = tier.count
  stats.byTier = tierSum

  const declared = base.declaredStats
  if (declared !== null) {
    const mismatched = []
    if (declared.installed !== null && declared.installed !== stats.installed) mismatched.push(`installed ${declared.installed}≠${stats.installed}`)
    if (declared.failed !== null && declared.failed !== stats.failed) mismatched.push(`failed ${declared.failed}≠${stats.failed}`)
    if (declared.outdated !== null && declared.outdated !== stats.outdated) mismatched.push(`outdated ${declared.outdated}≠${stats.outdated}`)
    if (declared.healthy !== null && declared.healthy !== stats.healthy) {
      mismatched.push(`healthy 文件自报 ${declared.healthy}≠面板 ${stats.healthy}（文件口径是「活着且启用」，面板口径是「没坏且没禁用」，见 stats.healthyRule）`)
    }
    if (mismatched.length > 0) {
      base.warnings.push(`文件自报 stats 与逐条重算不一致（面板以重算为准）：${mismatched.join('；')}`)
    }
  }
  if (base.declaredMismatch.length > 0) {
    base.warnings.push(`数据侧自报 ${base.declaredMismatch.length} 条对不上的账：${base.declaredMismatch.slice(0, 3).join('；')}`)
  }

  return finish({
    ...base,
    status: 'ok',
    reason: null,
    hint: items.length === 0 ? '文件读通了，但卡片数组是空的 —— 建库脚本可能只跑了半截。' : null,
    stats,
    groups: groupsPayload,
    tiers: tiersPayload,
    ungrouped,
    unclassified,
    items,
  })
}
