/**
 * dsh-plugin-vitality · Host 半边 / HTTP 小工具
 *
 * 这些路由跑在本机回环地址上。真正的威胁不是「本机其它进程」（它本来就能读你的文件），
 * 而是**浏览器里的第三方页面借用户身份打过来**（CSRF / DNS rebinding）。所以三道闸：
 *   1. 带 Origin 但 Host 对不上的请求，一律拒绝；
 *   2. Sec-Fetch-Site 明确是 cross-site 的，一律拒绝；
 *   3. 写操作必须 application/json —— 跨站表单发不出这个 content-type。
 *
 * 本插件对外只有只读接口 + 一个「重新读取」的 POST；即便如此也照上面三道闸来，
 * 因为「只读」不等于「无害」（数据路径与统计结果本身也是信息）。
 */
import { isIP } from 'node:net'

/** 去掉端口、去掉 IPv6 方括号，返回小写主机名。 */
export function hostnameOf(hostHeader) {
  if (typeof hostHeader !== 'string') return ''
  let value = hostHeader.trim()
  if (value === '') return ''
  // [::1]:57388 / [::1]
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end === -1) return ''
    return value.slice(1, end).toLowerCase()
  }
  const colon = value.indexOf(':')
  // 只切一次：IPv4 里没有冒号，IPv6 字面量必须走上面的方括号分支
  if (colon !== -1) value = value.slice(0, colon)
  return value.toLowerCase()
}

/**
 * Host 名是否可信：localhost、任意 IP 字面量（127.0.0.0/8、::1 等），
 * 外加配置里的白名单。其余一律拒绝。
 */
export function isAllowedHost(hostHeader, allowHosts) {
  const name = hostnameOf(hostHeader)
  if (name === '') return false
  if (name === 'localhost') return true
  if (isIP(name) !== 0) return true
  if (Array.isArray(allowHosts)) {
    for (const entry of allowHosts) {
      if (typeof entry === 'string' && entry.trim().toLowerCase() === name) return true
    }
  }
  return false
}

/**
 * 同源判定。没有 Origin 的请求（curl / 原生客户端 / 同文件 fetch 的某些情况）放行，
 * 有 Origin 就必须是本机。
 */
export function sameOrigin(req, allowHosts) {
  const site = req.headers['sec-fetch-site']
  if (typeof site === 'string' && site.trim().toLowerCase() === 'cross-site') return false

  const origin = req.headers.origin
  if (origin === undefined || origin === null || origin === '') return true
  let parsed
  try {
    parsed = new URL(String(origin))
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  return isAllowedHost(parsed.host, allowHosts)
}

/** 写一条 JSON 响应；不返回内容长度以外的东西，也不留 chunked。 */
export function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

/** `{ok:true, value}` —— 前端只有一种成功形状。 */
export function sendOk(res, value) {
  sendJson(res, 200, { ok: true, value })
}

/** `{ok:false, error:{code,message}}` —— 前端只有一种失败形状。 */
export function sendError(res, status, code, message) {
  sendJson(res, status, { ok: false, error: { code, message } })
}

/** 读请求体（带上限），返回解析后的对象；空体给 `{}`。 */
export async function readJsonBody(req, maxBytes) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : 65536
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) {
      const error = new Error(`请求体超过上限（${size} > ${limit} 字节）`)
      error.code = 'BODY_TOO_LARGE'
      throw error
    }
    chunks.push(chunk)
  }
  if (size === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    const parsed = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const error = new Error('请求体必须是 JSON 对象')
      error.code = 'BODY_NOT_OBJECT'
      throw error
    }
    return parsed
  } catch (cause) {
    if (cause && cause.code) throw cause
    const error = new Error('请求体不是合法 JSON')
    error.code = 'BODY_NOT_JSON'
    throw error
  }
}

/** 方法判定：大小写不敏感，HEAD 当 GET 用。 */
export function methodOf(req) {
  const raw = typeof req.method === 'string' ? req.method.toUpperCase() : 'GET'
  return raw === 'HEAD' ? 'GET' : raw
}
