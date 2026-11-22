# dsh-plugin-vitality · 插件活力台

把「这个 DSH 里的插件生态现在什么状态」变成右栏里一张能扫的表：谁健康、谁版本落后、谁久未更新、谁已经装载失败，并且按使用频率分成五档给它们排座次。

Host 侧只读一个 JSON 文件，浏览器侧只读 Host 的 HTTP 面 —— 面板不读文件、不猜路径、不连外网。

## 安装

**桌面版（手上只有 DSH Desktop，PATH 里没有 `dsh` 命令）走这条**：

1. 插件 → 安装 bundle（`plugin_manager action=install_bundle`），target 填包名或本地目录；
2. 装完**重启 DSH 主进程**（host 侧新增 patch 要重新加载），再关掉右栏面板 tab、从 `+` 重新打开，
   菜单里出现「插件活力台」。

有 CLI 的机器（语法见下，本机未验证）：

```bash
dsh plugin --profile desktop add dsh-plugin-vitality      # 安装
dsh plugin --profile desktop remove dsh-plugin-vitality   # 卸载
```

> **诚实标注**：`dsh` CLI 存不存在取决于安装方式 —— 桌面版 DSH 不带 CLI（本机 `Get-Command dsh` 查无，
> 只有 `DeepSeek Harness.exe`）。上面两行 CLI **我们无法在本机验证**，所以它不是唯一途径；
> 桌面版请用第 1 步的图形界面，卸载用插件页里的移除 bundle。「装完刷新页面」在桌面 App 里要换成
> 「重启主进程 + 重开面板 tab」（App 没有 `Ctrl+R` 重载入口）。


---

## 1. 界面

右侧栏 `+` 菜单第 7 项 **「插件活力台」**（`guide.order = 45`，紧跟内置项，首屏可见）。

```
┌ 插件活力台                                    [刷新] ┐
│ 数据 2026-11-07 20:35 · 12 分钟前 · 市场 9305 个     │
├───────────────┬───────────────┐
│ 已装 275      │ 健康 240      │   ← 四个计数卡
│ 待更新 30     │ 加载失败 1    │
├───────────────┴───────────────┤
│ 全部 275  高频 12  中频 40  低频 88  濒危 9 …     │  ← 空组不渲染
│ [只看问题]                    [🔍 搜插件名/分类]   │
├───────────────────────────────────────────────────┤
│▌dsh-ppt                              待更新        │  ← 左边缘状态色条
│  0.19.0 → 0.20.5 · document · 8 天没更新 · 用过 27 次│
│  版本落后：latestVersion 0.20.5                 │
└───────────────────────────────────────────────────┘
```

- **四个计数卡**：已装 / 健康 / 待更新 / 加载失败（"待更新"卡片附带「含 N 项久未更新」小字）。
- **五档分组**：`high` 高频 / `mid` 中频 / `low` 低频 / `dormant` 濒危 / `extinct` 灭绝，另有「未分层」兜底档（数据里 `tier` 缺失或不在五档内）。
- **每行**：插件名 · 已装版本 → 最新版本 · 分类 · 距上次更新天数 · 会话内使用次数 · 状态徽标。
- **过期项显眼**：版本落后与久未更新的字段加粗变色、行左边缘出现 3px 状态色条、`加载失败` 整行浅红底。
- **排序**：加载失败 → 待更新 → 久未更新 → 正常，同级按使用次数降序。
- 界面全中文，配色只用 `--dsw-alias-*` / `--dsw-static-*` 主题 token，跟随明暗主题。

## 2. 数据从哪来

唯一的数据源是一份 JSON 文件，默认路径（`DSH_HOME` 缺省 `~/.dsh`，文件名固定）：

```
$DSH_HOME/vitality/插件体检.json
```

由建库脚本产出。**契约有两版，两版都认**（v2 用 `items[]`，v1 用 `installed[]`，v1 保留是因为数据侧回退过）：

```jsonc
{
  "schemaVersion": 2,                  // 2 = items[]；1 = installed[]（兼容保留）
  "generatedAt": "2026-11-07T12:41:16+00:00",
  "generator": "<建库脚本>",
  "contract": "数据契约-v2",
  "dataWindow": { "windowDays": 30, "usageStart": "…", "usageEnd": "…" },
  "denominators": { "loaderEntries": 275, "marketPlugins": 9305, "toolCallsScanned": 36119 },
  "stats": {
    "total": 36, "failed": 0, "outdated": 11, "disabled": 5,
    "byTier": { "high": 4, "mid": 19, "low": 4, "dormant": 9, "extinct": 0 },
    "byState": { "active": 6, "unknown": 18, "neutral": 10, "needs_repair": 2 },
    "mismatch": []
  },
  "items": [{
    "name": "dsh-ppt",                 // 显示名（市场里 9305 条只有 8521 个唯一值，会重名）
    "npm": "dsh-ppt",                  // npm 包名 —— join 主键
    "owner": "…",
    "hubGroup": "日常工具",             // 七组之一（v2 生产者已归好组）
    "installedVersion": "0.19.0",
    "latestVersion": "0.20.5",
    "outdated": true,
    "usageCount_30d": 41,
    "daysSinceUpdate": 6,
    "fiberPhase": "active", "enabled": true, "loadError": false,
    "tier": "high",                    // high|mid|low|dormant|extinct，缺失则进「未分层」
    "state": "active",                 // v2 健康状态机
    "score": 0.72,
    "scoreParts": { "usage": 0.6, "freshness": 0.5, "maintenance": 0.9, "health": 1 },
    "reasons": [{ "code": "outdated", "text": "本地 0.19.0 < 最新 0.20.5", "evidence": "registry dist-tags.latest" }]
  }],
  "groups": [                          // v2：七组，order/计数/市场体量都由数据侧给
    { "key": "ui", "label": "界面与观感", "order": 1, "count": 4, "marketCount": 2503 }
  ]
}
```

**本插件不发明分层，也不发明分组**：`tier` 只有数据文件给了才认，缺失/非法一律进「未分层」；`groups` 的组序直接取文件里的 `order`（缺失才退回内置常量）。`hubGroup` 由 host 侧读分组映射 CSV（`config.groupMapPath`）兜底，**client 里没有任何一条 category→分组 的映射**。`stats` 一律逐条重算；`healthy = installed − failed − disabled`（待更新有独立卡片，不重复扣），与文件自报不一致时以重算为准并记 warning。

## 3. HTTP 接口（Host 侧）

挂载在 `/vitality/api/`：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/vitality/api/ping` | 存活探测，回 `{ok:true,value:{ok:true,version}}`；还带 `dataPath` / `poolPath` / 两个 `cachedStatus` |
| GET | `/vitality/api/panel` | 面板视图模型（缓存命中会带 `cached:true`）；`value.pool` 是收录池摘要块 |
| GET | `/vitality/api/snapshot` | 与 `panel` **同一份**（别名：早期接口叫 panel，验收文档里写作 snapshot，两个都留） |
| GET | `/vitality/api/pool` | 第二块·收录池：`{status, generatedAt, counts, items[], warnings, contract, file}` |
| POST | `/vitality/api/refresh` | 强制重读**两个**数据文件，要求 `content-type: application/json` |

### 3b. 第二块：收录池（pool）

第二块与第一块**数据源不同、故障域不同**：第一块读 `插件体检.json`（已装插件），第二块读 `收录池.json`
（还没装、正在挑的东西，默认 `$DSH_HOME/vitality/收录池.json`，配置项 `poolPath`）。

- **`counts` 原样透传**：池文件里的 `counts.total / byVacancy / installable` 是生成侧的权威结果；本插件只在其与逐条重数不一致时回一条 `warning`，不覆盖。
- **`installable` 三态**：`true` / `false` / `null`；`null` 在界面上是「❓未测」，**不是** false，也不留空。
- **排序**：`空位 → 半空 → 有主`，同档 `已装 > 未装`，再按名字。**不按 stars/downloads**（热度是炫耀性状）。
- **降级**：池文件缺失/损坏时 `/pool` 仍 200，`value.status` 为 `missing | invalid | unreadable | too-large` 并附 `reason` + `hint`；面板只把第二块换成一句说明，**第一块照常渲染**（降级分支里也挂着第二块，反之亦然）。
- **五枚芯片恒定**：`全部 / 空位 / 半空 / 有主 / 已装`，某档为 0 时只变淡不隐藏（教训：`count===0` 不渲染会让整条主轴消失）。
- 自测：`_selftest\test-pool.mjs`（host，66 条）与 `_selftest\test-pool-client.mjs`（从源码切函数跑沙箱，31 条）——**这两个脚本在源码仓库里，不随 npm 包发布**（`files` 不含 `_selftest/`），装包的用户跑不到，见 §7。

统一信封：成功 `{ok:true,value}`，失败 `{ok:false,error:{code,message}}`。

**三道闸**（与内置插件同口径）：

1. `Host` 必须是 localhost / IP 字面量 / 配置白名单，否则 403 `HOST_NOT_ALLOWED`；
2. `Origin` 存在时必须同源，`Sec-Fetch-Site: cross-site` 一律 403 `CROSS_ORIGIN`（无 Origin 的 `curl` 放行，便于验收脚本）；
3. 写操作必须 `content-type: application/json`，否则 415。

**缓存**：按 `(mtimeMs, size, missing)` 命中。数据文件被替换、被重写 → 下一次 `panel` 自动重读，**不需要重启插件，也不需要重启 DSH**。

## 4. 数据文件缺失 / 损坏 / 版本升级时的降级

`loadSnapshot()` 从不抛异常，把问题变成 `status + reason + hint`；面板把这三样摊在一张卡片上，**不会白屏**：

| status | 触发条件 | 面板显示 | 用户能自救吗 |
| --- | --- | --- | --- |
| `missing` | 文件不存在 | 「体检数据还没生成」+ 原因 + hint | 等生成 |
| `unreadable` | 权限 / 被独占 / 是目录 | 「体检数据读不了」 | 改权限 |
| `invalid` | JSON 解析失败 / 空文件 / 版本认得但关键数组缺失 | 「体检数据用不了」+ 具体是哪一处不合约 | 多半只能等 |
| `unsupported` | **JSON 合法、但 `schemaVersion` 不认识**（如 99） | 「数据格式升级了，插件没跟上」+ 明说**不是文件损坏** | **能**：关 tab 重开 / 更新插件 |
| `too-large` | 超过 `maxBytes`（默认 16MB） | 「体检数据大得离谱」，提示可能配错路径 | 改配置 |
| `ok` | 正常 | 正常面板 | — |

判定顺序是刻意的：`JSON.parse 失败` → 损坏；`parse 成功但版本不认识` → **版本升级**；`版本认识但数组缺失` → 写了一半。**把「用户能自己解决的」报成「只能等」，是最贵的一种错误信息** —— 这一条是本插件工程质量上最要紧的设计。

降级卡片上还有：**原因**（路径就在这里，不重复显示）、文件大小·mtime、**期望的文件长什么样**（展开看契约字段）、`重新读取` 按钮、读取时间。降级态**不出现**右上角「刷新」——同一个诉求只留一个入口。

其他容错：单条记录缺 `name` 会被跳过并计 warning；`usageCount: "12"` 这类字符串数字会被解析；`generatedAt` 非法只记 warning 不影响出数；解析失败且期间 mtime 变过（正在写）会自动重读一次；`reasons` 的字符串机器码与 v2 对象两种形状都归一成 `{code,text,evidence}`，**界面上永远不出现 snake_case**。

## 4b. 前端兼容层：老宿主也不许「功能消失」

改 host 代码要重启 DSH，改 client 只要关 tab 再开 —— 于是**必然存在「新前端 + 旧宿主」的窗口期**。这个窗口期里，前端不能把功能藏起来，只能把缺失的东西说清楚。三处兜底：

| 缺什么 | 后果（如果不管） | 兜底 |
| --- | --- | --- |
| `payload.tiers`（旧宿主没有） | 频段芯片计数取不到 → **五枚芯片整排消失**，用户以为面板没有分层功能 | `tierCountsOf()` 三条路：`tiers` → `groups`（认 `tier` / `key` / 中英 label 三态，**命中 ≥2 档**才认定是档位型 groups）→ 直接数 `items[].tier` |
| `item.hubGroup`（旧宿主没有） | 36 条全落「未分组 36」，看起来像数据坏了 | 按 **hub 覆盖率**选路：≥0.6 → 七组分段；<0.6 → **平铺** + 一行「当前跑的是旧版宿主」。**不拿 23 个分类码硬凑七组**（实测 21 个桶、5 个桶名本身就是七组名，硬分会得到一堆单条组——那是另一种假结构） |
| `market.updated` 为 null | 头部露出「快照 —」 | 退成「市场 9305 个」，不显示空占位 |

配套两条硬规矩：

- **档位芯片无条件渲染**。`count === 0` 时灰显（`opacity .55`）+ tooltip「这一档没有插件」，**不删 DOM**。「少一枚」等于告诉用户这一档不存在，而「变淡」只是陈述。
- **七组组头则相反**：没有记录的组不出现。档位是主轴（必须全），分组是索引（有内容才立）。

自测（源码仓库内，不随包发布）：`_selftest/test-client-compat.mjs`（31 条）用**真机旧 payload** 当 fixture，从源码切出 `tierCountsOf` / `groupOfItem` 等纯函数跑，验的就是上表三行。

## 5. 配置

全部可选，`apply(ctx, rawConfig)` 读：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `dataPath` | `$DSH_HOME/vitality/插件体检.json` | 支持 `~` 与环境无关的绝对路径 |
| `staleDays` | `30` | 超过多少天没更新算「久未更新」 |
| `maxBytes` | `16777216` | 单次读取上限 |
| `maxBodyBytes` | `65536` | 请求体上限 |
| `allowHosts` | `[]` | 额外允许的 Host（反代/自定义域名用） |

改默认值请在 **profile 的补丁层**按 id 覆盖，不要改包内文件：

### 数据文件放哪（给别人装的默认位置）

四个数据文件统一放 **`$DSH_HOME/vitality/`**（`DSH_HOME` 缺省 `~/.dsh`，所以本机就是 `~/.dsh/vitality/`），文件名固定：

| 文件 | 用途 | 缺省逻辑 |
| --- | --- | --- |
| `插件体检.json` | 第一块·已装插件（契约见 §2） | 缺 / 坏 → 第一块降级，面板写明原因 |
| `分类映射.csv` | `market_category → hub_group` 的唯一真相（§2） | 缺 → 分组退回内置常量，并记一条 warning |
| `市场-9305.json` | 9305 这个分母的出处、每组市场体量 | 缺 → 分母与体量显示 missing，不编数字 |
| `收录池.json` | 第二块·收录池 | 缺 / 坏 → `/pool` 仍 200，`status=missing|invalid`，第一块照常渲染 |

**四个文件都不存在时插件照常启动**：不报错、不编数字，对应数据位显示 `missing` 并给一句 hint（这条有自测覆盖：9 种坏文件 / 8 种降级场景）。
`config.dataPath` / `groupMapPath` / `marketPath` / `poolPath` 可以逐个指到别处，支持 `~`。

```yaml
- id: vitality-panel
  config:
    dataPath: ~/.dsh/vitality/插件体检.json
    staleDays: 14
```

## 6. 安装 / 卸载 / **改完代码怎么让它生效**

桌面版也能装、也能让改动生效，只是没有 CLI：装/卸走「插件 → 安装/移除 bundle」；
**host 侧改动（`lib/index.js`、`lib/snapshot.js`）要重启 DSH 主进程**，
**界面改动（`lib/client.js`）关掉面板 tab 再从 `+` 打开**（桌面 App 里没有 `Ctrl+R` 重载入口）。

```powershell
# 安装（已发布 / 本地目录二选一）
plugin_manager action=install_bundle target="dsh-plugin-vitality"
plugin_manager action=install_bundle target="<本机插件目录的绝对路径>"

# 卸载
plugin_manager action=remove_bundle target="dsh-plugin-vitality"
```

安装只改两处：profile `package.json` 的 `dependencies` 与 `dsh.profile.bundles` 各加一行；**不手改** `cordis.patch.yml` 主文件（条目由本包自带的 `cordis.patch.yml` 提供）。

### 改完代码必须同步（最容易忘的一步）

`file:` 依赖在 pnpm 装的时候是**一次性拷贝**，不是符号链接 —— 改源目录后 profile 里那份**不会跟着变**，刷新页面永远看不到新代码。要么重新安装一次，要么把改过的文件拷进 profile 的插件目录（只同步 `lib/`、`locale/`、`package.json`、`cordis.patch.yml`、`icon.svg`、`README.md` 这几项）：

```powershell
# 维护者本机脚本（在源码仓库里，不随包发布；路径按你机器改）
node <源码目录>\sync.mjs          # 推过去
node <源码目录>\sync.mjs --check  # 只核对不写
```

（PATH 里没有 `node` 时，用你机器上 DSH 自带运行时的 node 可执行文件。`DSH_PROFILE_DIR` 可覆盖目标 profile。）

### 同步之后，什么需要什么才能生效

| 改的是 | 生效方式 | 无效的做法 |
| --- | --- | --- |
| `lib/client.js`（界面） | **关掉面板 tab，再从 `+` 重新打开**（挂载时才拉新 client） | `Ctrl+R` / `F5` / 菜单重载 —— 桌面 App 里都没有重载入口 |
| `lib/index.js` `lib/snapshot.js`（host） | **重启 DSH 主进程** | `set_plugin enabled=false/true`、重新 `install_bundle` —— 都不会重新 `import` 模块（ESM 缓存按 URL 命中） |
| 数据文件 `插件体检.json` | 不用做任何事：host 按 `(mtime,size)` 缓存，面板 45s 自动跟随 | 重启 host（没必要） |

**证据**：profile 四文件 sha256 与源目录完全一致，而 `/vitality/api/panel` 仍返回旧形状（`tiers:[]`、`warnings:["…按 1 解析…"]`）—— 改文件不重载，铁证。

## 7. 自测

**发布包里没有自测脚本**：`files` 只发 `lib/`、`cordis.patch.yml`、`package.json`、`icon.svg`、`locale/` 两份、`README.md`、`LICENSE`、`CHANGELOG.md`。下面这套断言在**源码仓库内**（`40-落地/_selftest/`），从 npm 装的人跑不到 —— 这不是缺陷，是本版本的取舍（自测脚本要按本机路径改，收益不抵风险）。

| 脚本 | 断言数 | 覆盖 |
| --- | --- | --- |
| `_selftest/test-host.mjs` | 84 条（host 侧合计） | 数据层 9 种坏文件、同源栅栏、缓存、404/405/415、面板降级、client.js 静态检查 |
| `_selftest/test-pool.mjs` | 66 条 | 收录池解析、排序、五枚芯片 |
| `_selftest/test-pool-client.mjs` / `test-client-compat.mjs` | 31 条 | 用真机旧 payload 当 fixture，从源码切纯函数跑沙箱 |

在源码仓库里这样跑（开发机，`node` 用 DSH 自带运行时或你 PATH 里的）：

```powershell
node 40-落地\_selftest\test-host.mjs
# → ==== ALL PASS  pass=84 fail=0 ====
```

**装包的用户能自己验什么**（都在包里，不需要自测脚本）：
- 右栏 `+` 能打开「插件活力台」，五档/七组芯片与卡片正常渲染；
- `plugin_manager action=list_plugins` 里能看到 `dsh-plugin-vitality`；
- 访问 `<你的 DSH 地址>/vitality/api/ping` 回 `{"ok":true,...}`；
- 把 `dataPath` 指到一个不存在的文件，面板应显示 `missing` + reason，**不是**空白或 0。

## 8. 目录

```
dsh-plugin-vitality/
├── package.json          # main=host 半边；dsh.client=浏览器半边；dsh.bundle=patch
├── cordis.patch.yml      # 只插入一行 loader entry（id: vitality-panel）
├── icon.svg              # 自绘图标（心跳线 + 拼图块 + 三状态点）
├── locale/{zh,en}.json   # 插件元数据（plugin_manager 展示用）
└── lib/
    ├── index.js          # inject=['webServer']；路由注册在 ctx.effect 里
    ├── snapshot.js       # 读文件 → 归一化视图模型（从不抛）
    ├── http.js           # 同源/Host 栅栏 + JSON 信封 + 请求体读取
    └── client.js         # 浏览器半边：sidebarRightTabs + slots，纯 JS 零构建
```

## 9. 几个取舍

- **零依赖**：不引 `@deepseek-ai/schemastery`（因此不导出 Config schema，靠 `normalizeConfig` 兜底）。本地目录安装时少一次依赖解析，就少一次装不上。
- **不做 `ctx.set` 服务**：这个 profile 里连内置插件都用 `ctx.get('sidebarRightTabs')` 这种软取；自己 `ctx.set` 一次抛错会把 fiber 直接弄成 failed。对外接口就是 HTTP，够用且可被 `curl` 复核。
- **浏览器侧不 try/catch 包一切**：面板外层有 `ErrorBoundary`，报错会显示错误文本而不是白屏；但取数失败走正常状态机，能 `重试`。
- **空组不渲染**：本机只装几十个插件，五档里必有空档，渲染空 chip 只是占地方。
- **`healthy` 只有一种算法**：`installed − failed − disabled`。待更新有自己的卡片，不重复扣。文件自报的 `healthy` 会被拿来对账，不一致就出中文 warning —— 宁可吵，也不要两个数静默地并存。
- **v1/v2 双契约**：v2 读 `items[]`，v1 读 `installed[]`。旧路径不删，是因为数据侧真的回退过一次；删掉就等于「数据一回退，面板就瞎」。
- **版本不认识单列一档**：`status:'unsupported'` 与 `invalid` 严格分开。前者用户能自救（重开 tab / 更新插件），后者只能等。合并成一档会让可解决的问题看起来像事故。
- **牌子顺序 `disabled` 高于 `outdated`**：一个被禁用的插件同时有新版本时，说「已禁用」比说「待更新」有用 —— 禁用是用户自己的决定。
- **自动跟随 45s**：数据文件被重新生成后不用手点刷新；host 侧按 `(mtime,size)` 缓存，文件没变时这次轮询几乎零成本。手动「刷新」仍在，用于强制丢缓存重读。
- **`npm` 与 `owner` 进了契约**：市场快照里 `name` 只有 8521 个唯一值，重名必须靠 npm 包名当 join 主键。

## 10. 更新记录

### 0.2.0 · 2026-11-17

**面板自己说出数据多旧。** 之前头部副标题只显示「数据 <时刻>」，而且那个「N 天前」的 `ageText` 算出来从没被渲染（死代码，写到最后忘了接）。现在两件事都补上：

- 天数 ≥ 3 时，副标题最前面出现 **「数据已 N 天未更新」**，并使用 warn 色（其余时候仍是淡化色，正常态不该抢眼）。
- `ageText`（如「9 天前」）真正进入副标题，紧跟过期提示。

起因是实测：本机面板显示「已装 34 / 健康 34 / 待更新 0 / 加载失败 0」，而那四个数字来自 **2026-11-08 02:36** 生成的 `插件体检.json`；同一时刻 profile 里实际直依赖 47、真实待更新 23。面板不刷新自身数据时，看起来永远健康——所以「这份数据多旧」必须由面板自己说。

配套（在数据侧，不在本仓库）：体检脚本的 `expectedCards` 基线改成自校准、`npm` 阶段对已装包强制刷新 dist-tags、loader 抓取去掉写死的 274 改为与 host total 对账、`groups` 增加「未分类」桶让 `sum(count) === items.length` 恒成立。

### 0.1.0

首个版本：右栏面板 + `插件体检.json` 契约（v1/v2）+ 五档分层 + 收录池 + 分类映射。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
