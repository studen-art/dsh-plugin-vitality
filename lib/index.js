/**
 * dsh-plugin-vitality · Host 半边
 *
 * 插件活力台的数据面：把 `插件体检.json` 变成一个**只读** HTTP 接口，供浏览器半边取数。
 *
 * 设计取三点保守：
 *   · 只 inject `webServer`（没有它这个插件没有意义），其余服务一律不依赖；
 *   · 不导出 Config schema —— 少一个 @deepseek-ai/schemastery 依赖，装的时候不会因为
 *     解析不到依赖而整棵树挂掉；配置项在 apply 里做防御性归一，缺字段用默认值；
 *   · 每个 route 的错误都收敛成 `{ok:false,error}`，`apply` 本身不做任何可能抛的动作。
 *
 * 接口（全部挂在 `/vitality/api`，同源栅栏见 lib/http.js）：
 *   GET  /vitality/api/ping      → {name, version, dataPath, poolPath, status}
 *   GET  /vitality/api/panel     → 面板视图模型（含降级信息 + pool 摘要块）
 *   GET  /vitality/api/snapshot  → 同 panel（别名，给按名字找接口的人）
 *   GET  /vitality/api/pool      → 收录池（第二块）：{status, generatedAt, counts, items[]}
 *   POST /vitality/api/refresh   → 强制重读两个数据文件，返回同一份视图模型
 */
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { DEFAULT_DATA_PATH, TIERS, loadSnapshot, statDataFile } from './snapshot.js'
import { DEFAULT_POOL_PATH, loadPool, poolSummary, statPoolFile } from './pool.js'
import {
  isAllowedHost,
  methodOf,
  readJsonBody,
  sameOrigin,
  sendError,
  sendOk,
} from './http.js'

/** 包信息只读一次；版本号会出现在 /ping 里。 */
const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

/** Cordis 插件名；等于 cordis.patch.yml 里那一行的 `name`。 */
export const name = 'dsh-plugin-vitality'

/** 版本号。 */
export const version = PKG.version

/** 只强制依赖 webServer。 */
export const inject = ['webServer']

/** 路由挂载点。 */
export const API_MOUNT = '/vitality/api'

const API_PREFIX = API_MOUNT + '/'

/** `~` / `~/x` 展开到主目录；其余原样（相对路径交给 path.resolve 按服务进程 cwd 解析）。 */
function expandHome(value) {
  if (value === '~') return os.homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2))
  return value
}

/**
 * 配置归一化。任何脏值都退回默认值 —— 这一层永远不会抛。
 * @param {Record<string, unknown>|undefined} rawConfig
 */
export function normalizeConfig(rawConfig) {
  const raw = rawConfig !== null && typeof rawConfig === 'object' && !Array.isArray(rawConfig)
    ? rawConfig
    : {}

  const dataPathRaw = typeof raw.dataPath === 'string' && raw.dataPath.trim() !== ''
    ? raw.dataPath.trim()
    : DEFAULT_DATA_PATH

  /* 第二块（收录池）的路径同样是可配置项；缺省指向侦察侧的产出。 */
  const poolPathRaw = typeof raw.poolPath === 'string' && raw.poolPath.trim() !== ''
    ? raw.poolPath.trim()
    : DEFAULT_POOL_PATH

  const allowHosts = Array.isArray(raw.allowHosts)
    ? raw.allowHosts.filter((entry) => typeof entry === 'string' && entry.trim() !== '').map((entry) => entry.trim().toLowerCase())
    : []

  return {
    dataPath: path.resolve(expandHome(dataPathRaw.replace(/\\/g, '/'))),
    poolPath: path.resolve(expandHome(poolPathRaw.replace(/\\/g, '/'))),
    staleDays: Number.isFinite(raw.staleDays) && raw.staleDays >= 0 ? Number(raw.staleDays) : 30,
    maxBytes: Number.isFinite(raw.maxBytes) && raw.maxBytes > 0 ? Number(raw.maxBytes) : 16 * 1024 * 1024,
    maxBodyBytes: Number.isFinite(raw.maxBodyBytes) && raw.maxBodyBytes > 0 ? Number(raw.maxBodyBytes) : 65536,
    allowHosts,
  }
}

/**
 * 快照存储：按 (mtime, size) 命中缓存，文件被替换就自动重读 ——
 * 所以数据文件更新后**不需要重启插件**，面板下一次取数就是新数据。
 */
export function createStore(config) {
  /** @type {{mtimeMs:number|null,size:number|null,missing:boolean,payload:object}|null} */
  let cache = null

  return {
    config,
    async read(force) {
      const stat = await statDataFile(config.dataPath)
      if (
        force !== true &&
        cache !== null &&
        cache.mtimeMs === stat.mtimeMs &&
        cache.size === stat.size &&
        cache.missing === stat.missing
      ) {
        return Object.assign({}, cache.payload, { cached: true })
      }
      const payload = await loadSnapshot({
        dataPath: config.dataPath,
        staleDays: config.staleDays,
        maxBytes: config.maxBytes,
      })
      cache = {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        missing: stat.missing,
        payload,
      }
      return Object.assign({}, payload, { cached: false })
    },
    peekStatus() {
      return cache === null ? null : cache.payload.status
    },
    clear() {
      cache = null
    },
  }
}

/**
 * 收录池存储（第二块）。与快照存储同一套思路：按 (mtime, size) 命中缓存，
 * 池文件被重新生成后下一次取数就是新数据，**不需要重启插件**。
 */
export function createPoolStore(config) {
  /** @type {{mtimeMs:number|null,size:number|null,payload:object}|null} */
  let cache = null

  return {
    config,
    async read(force) {
      const stat = await statPoolFile(config.poolPath)
      if (force !== true && cache !== null && cache.mtimeMs === stat.mtimeMs && cache.size === stat.size) {
        return Object.assign({}, cache.payload, { cached: true })
      }
      const payload = await loadPool({ poolPath: config.poolPath, maxBytes: config.maxBytes })
      cache = { mtimeMs: stat.mtimeMs, size: stat.size, payload }
      return Object.assign({}, payload, { cached: false })
    },
    peekStatus() {
      return cache === null ? null : cache.payload.status
    },
    clear() {
      cache = null
    },
  }
}

/**
 * 建 HTTP handler。所有异常收敛成 JSON，绝不让 webServer 收到一个 rejection。
 * @param {{store: ReturnType<typeof createStore>, poolStore?: ReturnType<typeof createPoolStore>, config: object}} deps
 */
export function createApi(deps) {
  const { store, config } = deps
  const poolStore = deps.poolStore || createPoolStore(config)

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  return async function handle(req, res) {
    try {
      /* 第一道：Host 必须是本机（或白名单） */
      if (!isAllowedHost(req.headers.host, config.allowHosts)) {
        return sendError(res, 403, 'HOST_NOT_ALLOWED', `Host 不在白名单内：${String(req.headers.host)}`)
      }
      /* 第二道：同源 */
      if (!sameOrigin(req, config.allowHosts)) {
        return sendError(res, 403, 'CROSS_ORIGIN', '拒绝跨站请求')
      }

      const url = new URL(req.url, 'http://127.0.0.1')
      const pathname = url.pathname
      let route
      if (pathname === API_MOUNT) route = ''
      else if (pathname.startsWith(API_PREFIX)) route = pathname.slice(API_PREFIX.length)
      else return sendError(res, 404, 'NOT_FOUND', `未知路径：${pathname}`)
      route = route.replace(/\/+$/, '').toLowerCase()

      const method = methodOf(req)

      if (route === '' || route === 'ping') {
        if (method !== 'GET') return sendError(res, 405, 'METHOD_NOT_ALLOWED', `${route || 'ping'} 只接受 GET`)
        return sendOk(res, {
          name,
          version,
          dataPath: config.dataPath,
          poolPath: config.poolPath,
          staleDays: config.staleDays,
          tiers: TIERS.map((tier) => tier.key),
          cachedStatus: store.peekStatus(),
          cachedPoolStatus: poolStore.peekStatus(),
        })
      }

      /* panel 与 snapshot 是同一份东西：早期接口叫 panel，验收文档里写作 snapshot，两个都留。 */
      if (route === 'panel' || route === 'snapshot') {
        if (method !== 'GET') return sendError(res, 405, 'METHOD_NOT_ALLOWED', `${route} 只接受 GET`)
        const [payload, pool] = await Promise.all([store.read(false), poolStore.read(false)])
        return sendOk(res, Object.assign({}, payload, { pool: poolSummary(pool) }))
      }

      if (route === 'pool') {
        if (method !== 'GET') return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'pool 只接受 GET')
        const pool = await poolStore.read(false)
        return sendOk(res, {
          status: pool.status,
          reason: pool.reason,
          hint: pool.hint,
          dataPath: pool.dataPath,
          generatedAt: pool.generatedAt,
          counts: pool.counts,
          items: pool.items,
          /* 芯片的「有哪些、什么顺序、叫什么」由生成侧给：漏传这两个字段，
           * 界面就只能退回内置词典（实测过：文件 7 枚、界面 6 枚 / 6 枚、界面 7 枚）。 */
          labels: pool.labels || null,
          chipOrder: Array.isArray(pool.chipOrder) ? pool.chipOrder : null,
          warnings: pool.warnings,
          file: pool.file,
          contract: pool.contract,
          elapsedMs: pool.elapsedMs,
          cached: pool.cached === true,
        })
      }

      if (route === 'refresh') {
        if (method !== 'POST') return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'refresh 只接受 POST')
        const contentType = String(req.headers['content-type'] || '').toLowerCase()
        if (!contentType.startsWith('application/json')) {
          return sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'refresh 要求 content-type: application/json')
        }
        let body = {}
        try {
          body = await readJsonBody(req, config.maxBodyBytes)
        } catch (error) {
          const code = error && error.code ? String(error.code) : 'BODY_INVALID'
          return sendError(res, 400, code, String(error && error.message ? error.message : error))
        }
        const requestedAt = Date.now()
        const [payload, pool] = await Promise.all([store.read(true), poolStore.read(true)])
        return sendOk(res, Object.assign({}, payload, {
          pool: poolSummary(pool),
          refresh: {
            requestedAt: new Date(requestedAt).toISOString(),
            elapsedMs: Date.now() - requestedAt,
            forcedBy: typeof body.reason === 'string' ? body.reason.slice(0, 120) : 'manual',
          },
        }))
      }

      return sendError(res, 404, 'NOT_FOUND', `未知接口：/${route}`)
    } catch (error) {
      const message = String(error && error.message ? error.message : error)
      try {
        sendError(res, 500, 'INTERNAL', `活力台内部错误：${message.slice(0, 300)}`)
      } catch {
        try { res.end() } catch { /* 连接可能已经断了 */ }
      }
    }
  }
}

/**
 * 插件入口。
 * @param {any} ctx
 * @param {Record<string, unknown>} [rawConfig]
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  const store = createStore(config)
  const poolStore = createPoolStore(config)

  ctx.effect(() => {
    const disposeRoutes = ctx.webServer.register({
      kind: 'prefix',
      path: API_MOUNT,
      handler: createApi({ store, poolStore, config }),
    })
    return () => {
      disposeRoutes()
      store.clear()
      poolStore.clear()
    }
  }, 'dsh-plugin-vitality: /vitality/api routes')
}
