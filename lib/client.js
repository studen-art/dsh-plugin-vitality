/**
 * dsh-plugin-vitality · 浏览器半边
 *
 * 只做两件事：
 *   1. 往右侧栏注册一个 tab 类型 `vitality`（带引导页入口）；
 *   2. 在 `sidebar.right.pane.tab` 里渲染「插件活力台」面板。
 *
 * 数据全部来自 Host 的 `/vitality/api/`。浏览器侧不读文件、不猜路径、不连外网，
 * 面板只负责把 Host 给的视图模型画出来 —— 包括 Host 说「数据文件读不到」的时候。
 *
 * 工程约束（对齐官方 UI 插件红线）：
 *   · 纯 JS、零构建、零运行时依赖，只 require('react')；
 *   · 不 require 任何 Harness Client 包，颜色只用主题 token（--dsw-alias-*），主题没有的用字面色；
 *   · 注册全部走 ctx.effect，卸载即释放；
 *   · 外面套一层 ErrorBoundary —— 面板自己炸了也只是显示一句错误，绝不白屏。
 */
;(function () {
  'use strict'

  var loader = typeof window !== 'undefined' ? window.__ModuleLoader__ : undefined
  if (!loader || typeof loader.load !== 'function') return
  /* 同一个 bundle 可能被送到页面两次（自己的 patch 一次，别的侧栏插件
     inject dsh-client-modules 再一次）。加载器按 id 去重、第二次注册直接抛错，
     那会把整个 web 启动流程打断 —— 整个右侧栏都不见了，不只是这一块。 */
  if (window.__dshVitalityLoaded) return
  window.__dshVitalityLoaded = true

  loader.load({
    id: 'dsh-plugin-vitality',
    factory: function (require) {
      var module = { exports: {} }
      var exports = module.exports
      Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

      var React = require('react')
      var h = React.createElement

      /** 词典命名空间与 tab kind 共用一个 id，便于对账。 */
      var NS = 'vitality'
      var KIND = 'vitality'
      var API = '/vitality/api/'

      /** 列表一屏先铺多少行；275 条全渲染没必要。 */
      var PAGE = 60
      /** 第二块（收录池）一屏铺多少行；池子目前 66 条，40 条足够看首屏。 */
      var POOL_PAGE = 40
      /** 五档分层：顺序与 Host 的 TIERS 一致。文案后置可改，键不可改。 */
      var TIERS = [
        { key: 'high', zh: '高频', en: 'High', color: 'var(--dsw-alias-state-error-primary, #e05a4f)' },
        { key: 'mid', zh: '中频', en: 'Mid', color: 'var(--dsw-alias-state-warn-primary, #c9821a)' },
        { key: 'low', zh: '低频', en: 'Low', color: 'var(--dsw-alias-brand-primary, #4176e6)' },
        { key: 'dormant', zh: '濒危', en: 'Dormant', color: '#8b6ee0' },
        /* extinct = 分层里的「可清理」档，不是生物学灭绝：本机没有家谱来源，判定不了有没有留下后代。
         * 键保持 extinct（数据与样式都按它走），只改给人看的词；旧文案「灭绝」仍作为别名被 tierKeyByLabel 认出。 */
        { key: 'extinct', zh: '可清理', en: 'Cleanable', aliasZh: '灭绝', color: 'var(--dsw-alias-label-secondary, #9aa0a6)' },
      ]

      /**
       * 七组中文名 → 组序。数据侧给了 groups[].order 就用它的，这里只在没给时兜底
       * （旧 host 的 groups 装的是五档，没有七组信息）。
       * 顺序取自 分组映射 CSV（`config.groupMapPath`，组序写死、不按 count 动态排）。
       * 注意：这是**排序**，不是映射 —— 分类码到七组的映射在数据侧，插件侧一个字都不许带。
       */
      var HUB_GROUP_ORDER = {
        '日常工具': 1, '场景工具': 2, '界面与观感': 3, '能力扩展': 4,
        '开发与运维': 5, '连接与提醒': 6, '插件管家': 7,
      }

      /* ───────────────────────────── 词典 ───────────────────────────── */

      var zh = {
        /* tab 条宽度只有 ~105px，5 个中文字会被截成「插件活力…」；全名留给面板标题。 */
        'tab.title': '活力',
        'tab.guide': '打开插件活力台',
        'tab.guideDesc': '插件的体检结果：健康 / 待更新 / 加载失败，按使用频率五档分层',
        'header.title': '插件活力台',
        'refresh': '刷新',
        'refreshing': '读取中…',
        'refresh.tip': '立即从磁盘读一次（数据文件变了下一次取数也会自动重读）',
        /* 头部那行只用短状态词：完整标题留给降级卡片，别让用户第一眼读到英文枚举。 */
        'status.missing': '数据未生成',
        'status.invalid': '数据读不出',
        'status.unreadable': '数据打不开',
        'status.too-large': '数据过大',
        'status.unknown': '状态未知',
        'status.unsupported': '数据格式升级了',
        'stat.installed': '已装',
        'stat.healthy': '健康',
        'stat.outdated': '待更新',
        'stat.failed': '加载失败',
        'stat.hint': '含 {n} 项久未更新',
        'filter.all': '全部',
        'filter.issues': '只看问题',
        'filter.unclassified': '未分层',
        'filter.emptyTier': '这一档没有插件',
        'filter.extinctNote': '非生物学灭绝：本机无家谱来源，无法判定是否留下后代',
        'group.compat': '当前进程跑的还是旧版宿主，拿不到七组信息：先按健康度平铺。关掉这个 tab 重开、或重启 DSH 后即按七组分门别类',
        'search.placeholder': '搜插件名 / 分类',
        'empty.title': '没有匹配的插件',
        'empty.desc': '换个关键词，或把筛选切回「全部」。',
        'empty.installed': '体检数据里一条插件记录都没有',
        'empty.installedDesc': '文件读通了，但 installed 是空数组 —— 建库脚本可能只跑了半截。',
        'loadFailed': '取数失败：{message}',
        'retry': '重试',
        'more': '显示更多（还有 {n} 条）',
        'footer.count': '共 {n} 条',
        'footer.sorted': '按问题优先排序',
        'footer.source': '数据源',
        'generated.unknown': '数据时间未知',
        'generated.at': '数据 {time}',
        'generated.age': '{n} 分钟前',
        'generated.ageHour': '{n} 小时前',
        'generated.ageDay': '{n} 天前',
        'generated.staleNote': '数据已 {n} 天未更新',
        'market.line': '市场 {total} 个 · 快照 {updated}',
        'market.total': '市场 {total} 个',
        'market.tip': '9305 这个分母的出处：{source}',
        /* 两个时间要分开说：文件是什么时候生成的，面板是什么时候读的。合成一个数就分不清新旧。 */
        'meta.fileAt': '文件 {time}',
        'meta.readAt': '读取 {time}',
        'meta.auto': '{n} 秒后自动重读',
        'group.market': '市场 {n}',
        'group.ungrouped': '未归组',
        'health.disabled': '已禁用',
        'stat.healthyHint': '没坏且没禁用（{rule}）；待更新另有卡片，不在这里重复扣',
        'stat.disabledHint': '其中 {n} 个 enabled=false',
        /* 原因码兜底：数据里给 text 就显示 text，没给才查这张表；查不到一律「其他原因」。 */
        'reason.code.outdated': '有更新可用',
        'reason.code.usage_unknown': '会话日志里查不到用量',
        'reason.code.not_in_market': '市场快照里没有这条',
        'reason.code.bundle_disabled': 'bundle 被禁用',
        'reason.code.passive_suspected': '调用密集但天数少，疑似被动触发',
        'reason.code.not_observable': '该字段不可观测',
        'reason.unknown': '其他原因',
        /* ── 第二块：收录池 ───────────────────────────────────────
           池子是「还没装的东西」，跟上面「已装插件」是两回事，所以文案里不出现"健康/失败"这类词。 */
        'pool.title': '收录池',
        'pool.count': '{n} 条',
        'pool.expand': '展开',
        'pool.collapse': '收起',
        'pool.all': '全部 {n}',
        'pool.vacancy.空位': '空位 {n}',
        'pool.vacancy.半空': '半空 {n}',
        'pool.vacancy.有主': '有主 {n}',
        'pool.installed': '已装 {n}',
        'pool.installedTag': '已装',
        'pool.installable.yes': '✅ 能装',
        'pool.installable.yesHint': '具备 dsh.bundle / dsh.client，且判据里没有阻断项',
        'pool.installable.no': '⛔ 不能装',
        'pool.installable.noHint': '判据里出现阻断项（如已装同 id 且冲突）',
        'pool.installable.unknown': '❓ 未测',
        'pool.installable.unknownHint': '还没验证能不能装 —— 未测不等于不能装',
        'pool.witness': '判据：{text}',
        'pool.empty': '池子里没有匹配的条目',
        'pool.emptyFilter': '换个筛选，或切回「全部」。',
        'pool.degraded': '收录池读不到（{status}）',
        'pool.missing': '池文件未生成：这一块先空着，上面已装插件不受影响。',
        'pool.sortedTip': '排序：空位 → 半空 → 有主；同档已装在前。不按热度排。',
        'pool.summary': '池 {total} · 已装 {installed} · 空位 {free}',
        'pool.more': '显示更多（还有 {n} 条）',
      'explain.failed': '最近一次加载失败，插件没起来',
      'explain.disabled': '在 profile 里被禁用',
      'explain.behind': '本地 {from}，市场最新 {to}',
      'explain.stale': '已 {n} 天没发版',
      'explain.byUsage': '按会话内使用频率归入「{tier}」档',
      'explain.none': '暂无异常',
        'score.parts': '使用 {usage} · 新鲜 {freshness} · 维护 {maintenance} · 健康 {health}',
        'health.ok': '正常',
        'health.stale': '久未更新',
        'health.outdated': '待更新',
        'health.failed': '加载失败',
        'health.okHint': '版本最新，且有近期活动',
        'version.unknown': '版本未知',
        'days.none': '更新天数未知',
        'days.today': '今天更新过',
        'days.n': '{n} 天没更新',
        'usage.none': '未使用',
        'usage.n': '用过 {n} 次',
        'category.none': '无分类',
        'tier.none': '未分层',
        'warnings.n': '{n} 条数据提醒',
        'warnings.toggle': '展开',
        'warnings.hide': '收起',
        'degraded.missing.title': '体检数据还没生成',
        'degraded.missing.desc': '插件本身是活的（Host 已在跑），只是要读的那份文件现在不在。这不是插件故障。',
        'degraded.invalid.title': '体检数据用不了',
        'degraded.invalid.desc': '文件在，但读不出来。通常意味着写了一半、被截断，或者写的不是这份契约。',
        'degraded.unreadable.title': '体检数据读不了',
        'degraded.unreadable.desc': '路径存在但打不开：可能是权限、被独占，或者它其实是个目录。',
        'degraded.too-large.title': '体检数据大得离谱',
        'degraded.too-large.desc': '超过读取上限。这份文件本该只有几百 KB，大得离谱多半是配错了路径。',
        'degraded.unsupported.title': '数据格式升级了，插件没跟上',
        'degraded.unsupported.desc': '文件是合法的，只是比插件认得的新。这不是文件损坏。关掉这个 tab 再从 + 重新打开；还不行就更新插件。',
        'degraded.reason': '原因',
        'degraded.hint': '怎么办',
        'degraded.contract': '期望的文件长什么样',
        'degraded.contractHide': '收起契约',
        'degraded.contractTop': '顶层字段',
        'degraded.contractItem': '每条记录字段',
        'degraded.recheck': '重新读取',
        'degraded.recheckTip': '强制丢弃缓存，从磁盘重读一遍',
        'degraded.checking': '读取中…',
        'degraded.time': '检查于 {time}',
        'crash.title': '面板出错了',
        'crash.desc': '这个错误已经把面板自己弄挂了，但不会影响 DSH 其它部分。',
      }

      var en = {
        'tab.title': 'Vitality',
        'tab.guide': 'Open plugin vitality',
        'tab.guideDesc': 'Health of the plugin ecosystem: healthy / outdated / failed, grouped into five usage tiers',
        'header.title': 'Plugin Vitality',
        'refresh': 'Refresh',
        'refreshing': 'Reading…',
        'refresh.tip': 'Read from disk now (a replaced file is also re-read on the next load)',
        'status.missing': 'data not generated',
        'status.invalid': 'data unusable',
        'status.unreadable': 'data unreadable',
        'status.too-large': 'data too large',
        'status.unknown': 'status unknown',
        'status.unsupported': 'data format upgraded',
        'stat.installed': 'Installed',
        'stat.healthy': 'Healthy',
        'stat.outdated': 'Outdated',
        'stat.failed': 'Failed',
        'stat.hint': 'incl. {n} stale',
        'filter.all': 'All',
        'filter.issues': 'Issues only',
        'filter.unclassified': 'Untiered',
        'filter.emptyTier': 'Nothing in this tier',
        'filter.extinctNote': 'Not biological extinction: no lineage source on this machine, so whether it left descendants cannot be determined',
        'group.compat': 'Running the previous host build: grouping by category. Restart DSH for the seven hub groups.',
        'search.placeholder': 'Filter by name / category',
        'empty.title': 'Nothing matches',
        'empty.desc': 'Try another keyword, or switch the filter back to All.',
        'empty.installed': 'The vitality file has no plugin records',
        'empty.installedDesc': 'It parsed fine, but `installed` is an empty array — the builder probably stopped halfway.',
        'loadFailed': 'Fetch failed: {message}',
        'retry': 'Retry',
        'more': 'Show more ({n} left)',
        'footer.count': '{n} rows',
        'footer.sorted': 'worst first',
        'footer.source': 'Source',
        'generated.unknown': 'data time unknown',
        'generated.at': 'data {time}',
        'generated.age': '{n} min ago',
        'generated.ageHour': '{n} h ago',
        'generated.ageDay': '{n} d ago',
        'generated.staleNote': 'data {n} d stale',
        'market.line': 'market {total} · snapshot {updated}',
        'market.total': 'market {total}',
        'market.tip': 'Where the total comes from: {source}',
        'meta.fileAt': 'file {time}',
        'meta.readAt': 'read {time}',
        'meta.auto': 'auto re-read in {n}s',
        'group.market': '{n} in market',
        'group.ungrouped': 'Ungrouped',
        'health.disabled': 'Disabled',
        'stat.healthyHint': 'Not broken and not disabled ({rule}); outdated has its own card',
        'stat.disabledHint': 'incl. {n} with enabled=false',
        'reason.code.outdated': 'A newer version exists',
        'reason.code.usage_unknown': 'No usage in session logs',
        'reason.code.not_in_market': 'Missing from market snapshot',
        'reason.code.bundle_disabled': 'Bundle is disabled',
        'reason.code.passive_suspected': 'Dense calls in few days — likely passive',
        'reason.code.not_observable': 'Field not observable',
        'reason.unknown': 'Other reason',
        /* ── Block 2: collection pool ─────────────────────────── */
        'pool.title': 'Collection pool',
        'pool.count': '{n} entries',
        'pool.expand': 'Show',
        'pool.collapse': 'Hide',
        'pool.all': 'All {n}',
        'pool.vacancy.空位': 'Open {n}',
        'pool.vacancy.半空': 'Half {n}',
        'pool.vacancy.有主': 'Taken {n}',
        'pool.installed': 'Installed {n}',
        'pool.installedTag': 'installed',
        'pool.installable.yes': '✅ installable',
        'pool.installable.yesHint': 'Has dsh.bundle / dsh.client and no blocking criterion',
        'pool.installable.no': '⛔ not installable',
        'pool.installable.noHint': 'A blocking criterion fired (e.g. conflicting installed id)',
        'pool.installable.unknown': '❓ untested',
        'pool.installable.unknownHint': 'Not verified yet — untested is not the same as "cannot install"',
        'pool.witness': 'Witness: {text}',
        'pool.empty': 'Nothing matches in the pool',
        'pool.emptyFilter': 'Try another filter, or switch back to All.',
        'pool.degraded': 'Collection pool unavailable ({status})',
        'pool.missing': 'Pool file has not been generated yet — only this block is empty.',
        'pool.sortedTip': 'Order: open → half → taken; installed first within a tier. Not sorted by popularity.',
        'pool.summary': 'pool {total} · {installed} installed · {free} open',
        'pool.more': 'Show more ({n} left)',
      'explain.failed': 'Last load failed — the plugin never started',
      'explain.disabled': 'Disabled in the profile',
      'explain.behind': 'Local {from}, latest {to}',
      'explain.stale': 'No release for {n} days',
      'explain.byUsage': 'Tiered "{tier}" by in-session usage',
      'explain.none': 'Nothing to report',
        'score.parts': 'usage {usage} · freshness {freshness} · maintenance {maintenance} · health {health}',
        'health.ok': 'OK',
        'health.stale': 'Stale',
        'health.outdated': 'Outdated',
        'health.failed': 'Failed',
        'health.okHint': 'Up to date and active',
        'version.unknown': 'version unknown',
        'days.none': 'update age unknown',
        'days.today': 'updated today',
        'days.n': 'no update for {n} d',
        'usage.none': 'never used',
        'usage.n': 'used {n}×',
        'category.none': 'no category',
        'tier.none': 'untiered',
        'warnings.n': '{n} data warnings',
        'warnings.toggle': 'show',
        'warnings.hide': 'hide',
        'degraded.missing.title': 'Vitality data not generated yet',
        'degraded.missing.desc': 'The plugin itself is alive (the host is serving); the file it reads is simply absent. This is not a plugin failure.',
        'degraded.invalid.title': 'Vitality data unusable',
        'degraded.invalid.desc': 'The file exists but cannot be read. Usually it is half-written, truncated, or not this contract.',
        'degraded.unreadable.title': 'Vitality data unreadable',
        'degraded.unreadable.desc': 'The path exists but cannot be opened: permissions, exclusive lock, or it is a directory.',
        'degraded.too-large.title': 'Vitality data absurdly large',
        'degraded.too-large.desc': 'Over the read cap. This file should be a few hundred KB; something is pointed at the wrong file.',
        'degraded.unsupported.title': 'The data format moved ahead of the plugin',
        'degraded.unsupported.desc': 'The file is valid — it is just newer than this plugin understands. Not corruption. Close this tab and reopen it from +; if that fails, update the plugin.',
        'degraded.reason': 'Reason',
        'degraded.hint': 'What to do',
        'degraded.contract': 'What the file should look like',
        'degraded.contractHide': 'Hide contract',
        'degraded.contractTop': 'Top-level fields',
        'degraded.contractItem': 'Per-record fields',
        'degraded.recheck': 'Re-read',
        'degraded.recheckTip': 'Drop the cache and read from disk again',
        'degraded.checking': 'Reading…',
        'degraded.time': 'checked at {time}',
        'crash.title': 'Panel crashed',
        'crash.desc': 'This error only broke the panel; the rest of DSH is unaffected.',
      }

      /* 插件页（plugins.tab / detail.badge / detail.section）用到的文案。
       * 单独一份再合并：这两处是新落点，全量重写 zh/en 风险比收益大。 */
      var PLUGIN_PAGE_I18N = {
        zh: {
          'plugins.tab': '活力',
          'plugins.title': '插件活力',
          'plugins.subtitle': '已装 {n} 个 · 有调用的 {used} 个',
          'plugins.all': '全部',
          'plugins.onlyIssues': '只看问题',
          'plugins.used': '用过 {n} 次',
          'plugins.usageUnknown': '未观测到调用',
          'plugins.uiOnly': '界面型，无调用日志',
          'plugins.usedToday': '今天用过',
          'plugins.lastUsedDays': '最近使用 {n} 天前',
          'plugins.updateFromTo': '本地 {a} → 市场 {b}',
          'plugins.upToDate': '已是最新',
          'plugins.open': '打开',
          'plugins.install': '去安装',
          'plugins.confirmInstall': '确认安装 {spec}？',
          'plugins.confirmYes': '确认',
          'plugins.confirmNo': '取消',
          'plugins.canInstall': '可装',
          'plugins.cannotInstall': '不可装',
          'plugins.untested': '未测',
          'plugins.untestedTip': '还没验证过能不能装 —— 未测不等于不能装',
          'plugins.installReason': '原因：{reason}',
          'plugins.candidates': '候选 · {n}（未安装）',
          'plugins.candidatesHint': '按占位强度排，不按星标',
          'plugins.empty': '没有匹配的插件',
          'plugins.degradedTitle': '体检数据读不到',
          'plugins.recheck': '重新读取',
          'plugins.detail.title': '运行与使用',
          'plugins.detail.tier': '档位',
          'plugins.detail.usage': '近 30 天',
          'plugins.detail.recent': '最近使用',
          'plugins.detail.maintenance': '维护',
          'plugins.detail.none': '—',
          'plugins.vps': '每月 {n} 版',
          'plugins.published': '{n} 天前发布',
        },
        en: {
          'plugins.tab': 'Vitality',
          'plugins.title': 'Plugin vitality',
          'plugins.subtitle': '{n} installed · {used} with calls',
          'plugins.all': 'All',
          'plugins.onlyIssues': 'Issues only',
          'plugins.used': 'used {n}×',
          'plugins.usageUnknown': 'no calls observed',
          'plugins.uiOnly': 'UI-only, no call log',
          'plugins.usedToday': 'used today',
          'plugins.lastUsedDays': 'last used {n} d ago',
          'plugins.updateFromTo': 'local {a} → market {b}',
          'plugins.upToDate': 'up to date',
          'plugins.open': 'Open',
          'plugins.install': 'Install',
          'plugins.confirmInstall': 'Install {spec}?',
          'plugins.confirmYes': 'Confirm',
          'plugins.confirmNo': 'Cancel',
          'plugins.canInstall': 'installable',
          'plugins.cannotInstall': 'blocked',
          'plugins.untested': 'untested',
          'plugins.untestedTip': 'Not verified yet — untested is not the same as uninstallable',
          'plugins.installReason': 'reason: {reason}',
          'plugins.candidates': 'Candidates · {n} (not installed)',
          'plugins.candidatesHint': 'ordered by incumbency, not by stars',
          'plugins.empty': 'Nothing matches',
          'plugins.degradedTitle': 'Vitality data unreadable',
          'plugins.recheck': 'Re-read',
          'plugins.detail.title': 'Runtime & usage',
          'plugins.detail.tier': 'Tier',
          'plugins.detail.usage': 'Last 30 d',
          'plugins.detail.recent': 'Last used',
          'plugins.detail.maintenance': 'Maintenance',
          'plugins.detail.none': '—',
          'plugins.vps': '{n} releases/mo',
          'plugins.published': 'published {n} d ago',
        },
      }

      /* ─────────────────────────── 主题 token ─────────────────────────── */

      var C = {
        text: 'var(--dsw-alias-label-primary, inherit)',
        sub: 'var(--dsw-alias-label-secondary, #8a8f98)',
        faint: 'var(--dsw-alias-label-secondary, #9aa0a6)',
        border: 'var(--dsw-alias-border-l2, rgba(128,128,128,0.28))',
        bg: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.07))',
        bg1: 'var(--dsw-alias-bg-layer-1, rgba(127,127,127,0.04))',
        accent: 'var(--dsw-alias-brand-primary, #4176e6)',
        danger: 'var(--dsw-alias-state-error-primary, #e5484d)',
      }

      var TONE = {
        ok: 'var(--dsw-alias-state-success-primary, #3f9f4f)',
        warn: 'var(--dsw-alias-state-warn-primary, #c9821a)',
        bad: 'var(--dsw-alias-state-error-primary, #e05a4f)',
        mute: 'var(--dsw-alias-label-secondary, #9aa0a6)',
      }

      /* ─────────────────────────── 小工具 ─────────────────────────── */

      function pad2(value) {
        return String(value).padStart(2, '0')
      }

      /** 2026-11-07 20:35 */
      function formatDateTime(ms) {
        var n = typeof ms === 'number' && isFinite(ms) ? ms : 0
        if (n <= 0) return ''
        var d = new Date(n)
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
          ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
      }

      function formatBytes(size) {
        var n = typeof size === 'number' && isFinite(size) ? size : -1
        if (n < 0) return ''
        if (n < 1024) return n + ' B'
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
        return (n / 1024 / 1024).toFixed(2) + ' MB'
      }

      function pickNumber(value) {
        return typeof value === 'number' && isFinite(value) ? value : 0
      }

      /** 取数：Host 只有一种形状 `{ok:true,value}` / `{ok:false,error}`。 */
      function getPanel() {
        return fetch(API + 'panel', { headers: { accept: 'application/json' } })
          .then(function (response) {
            return response.json().then(function (payload) {
              if (!payload || payload.ok !== true) {
                var message = payload && payload.error && payload.error.message
                  ? payload.error.message
                  : 'HTTP ' + response.status
                throw new Error(message)
              }
              return payload.value
            })
          })
      }

      function postRefresh() {
        return fetch(API + 'refresh', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ reason: 'panel' }),
        }).then(function (response) {
          return response.json().then(function (payload) {
            if (!payload || payload.ok !== true) {
              var message = payload && payload.error && payload.error.message
                ? payload.error.message
                : 'HTTP ' + response.status
              throw new Error(message)
            }
            return payload.value
          })
        })
      }

      /* 第二块（收录池）独立取数：pool 是另一个文件、另一份形状，
         坏掉不能连累上面那块已装插件，所以单独一条请求、单独一套降级。 */
      function getPool() {
        return fetch(API + 'pool', { headers: { accept: 'application/json' } })
          .then(function (response) {
            return response.json().then(function (payload) {
              if (!payload || payload.ok !== true) {
                var message = payload && payload.error && payload.error.message
                  ? payload.error.message
                  : 'HTTP ' + response.status
                throw new Error(message)
              }
              return payload.value
            })
          })
      }

      /* ─────────────────────────── 基础样式 ─────────────────────────── */

      function buttonStyle(primary, disabled) {
        return {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '4px',
          padding: '4px 10px',
          borderRadius: '8px',
          border: primary ? '1px solid transparent' : '1px solid ' + C.border,
          background: primary ? C.accent : 'transparent',
          color: primary ? '#fff' : 'inherit',
          font: 'inherit',
          fontSize: '12px',
          lineHeight: '18px',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.5 : 1,
          whiteSpace: 'nowrap',
        }
      }

      function chipStyle(active) {
        return {
          padding: '2px 9px',
          borderRadius: '999px',
          border: '1px solid ' + (active ? 'transparent' : C.border),
          background: active ? C.accent : 'transparent',
          color: active ? '#fff' : C.sub,
          font: 'inherit',
          fontSize: '11px',
          lineHeight: '18px',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }
      }

      function badgeStyle(tone, solid) {
        return {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          padding: '1px 7px',
          borderRadius: '999px',
          border: '1px solid ' + (solid ? 'transparent' : tone),
          background: solid ? tone : 'transparent',
          color: solid ? '#fff' : tone,
          fontSize: '10.5px',
          lineHeight: '16px',
          whiteSpace: 'nowrap',
          flex: '0 0 auto',
        }
      }

      function toneOf(health) {
        if (health === 'failed') return TONE.bad
        if (health === 'outdated') return TONE.warn
        if (health === 'stale') return TONE.warn
        return TONE.ok
      }

      /* ─────────────────────────── 组件 ─────────────────────────── */

      /** 一个计数卡。 */
      function StatCard(props) {
        return h('div', {
          title: props.title || undefined,
          style: {
            flex: '1 1 0',
            minWidth: 0,
            padding: '7px 9px',
            borderRadius: '8px',
            border: '1px solid ' + C.border,
            background: C.bg1,
          },
        },
        h('div', {
          style: {
            fontSize: '18px',
            lineHeight: '22px',
            fontWeight: 600,
            color: props.tone,
            fontVariantNumeric: 'tabular-nums',
          },
        }, String(pickNumber(props.value))),
        h('div', {
          style: { fontSize: '10.5px', lineHeight: '15px', color: C.sub, marginTop: '1px' },
        }, props.label),
        props.hint
          ? h('div', { style: { fontSize: '10px', lineHeight: '14px', color: C.faint, marginTop: '2px' } }, props.hint)
          : null)
      }

      /** 只读小标记。 */
      function Badge(props) {
        return h('span', { style: badgeStyle(props.tone, props.solid), title: props.title || undefined }, props.text)
      }

      /** 一行插件。左边缘一条状态色条：扫一眼就能看出哪行有问题。 */
      function PluginRow(props) {
        var item = props.item
        var t = props.t
        var health = item.health || 'ok'
        var tone = toneOf(health)

        var versionText
        if (item.installedVersion && item.latestVersion) {
          versionText = item.installedVersion === item.latestVersion
            ? 'v' + item.installedVersion
            : item.installedVersion + ' → ' + item.latestVersion
        } else if (item.installedVersion) {
          versionText = 'v' + item.installedVersion
        } else if (item.latestVersion) {
          versionText = '→ v' + item.latestVersion
        } else {
          versionText = t('version.unknown')
        }

        var daysText
        var daysAgo = item.daysSinceUpdate
        if (daysAgo === null || daysAgo === undefined) {
          daysText = t('days.none')
        } else if (daysAgo < 1) {
          /* 数据源给的是小数天（如 0.2），"0.2 天没更新" 不如"今天更新过"好读。 */
          daysText = t('days.today')
        } else {
          daysText = t('days.n', { n: Math.round(daysAgo) })
        }

        var usageText = item.usageCount === null || item.usageCount === undefined || item.usageCount <= 0
          ? t('usage.none')
          : t('usage.n', { n: item.usageCount })

        var primaryReason = ''
        if (item.reasons && item.reasons.length > 0) primaryReason = reasonText(item.reasons[0], t)
        /* reasons 为空时不能一个字不说：「为什么该清理」是这张表的立命之本。
           用行里已有的硬数据（版本差 / 天数 / 加载态 / 档位）拼一句人话 —— 这是**解释已有事实**，
           不是发明结论（分层仍然只认数据侧的 tier）。 */
        if (primaryReason === '') primaryReason = explainText(item, t, props.locale)

        return h('div', {
          style: {
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            padding: '6px 10px 6px 12px',
            borderBottom: '1px solid ' + C.border,
            background: health === 'failed' ? 'rgba(224,90,79,0.07)' : 'transparent',
          },
          title: [item.name, item.owner ? 'by ' + item.owner : null, item.npm ? 'npm: ' + item.npm : null]
            .filter(Boolean)
            .join('\n'),
        },
        h('span', {
          style: {
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: '3px',
            background: health === 'ok' ? 'transparent' : tone,
          },
        }),
        h('div', {
          style: { display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 },
        },
        h('span', {
          style: {
            flex: '1 1 auto',
            minWidth: 0,
            fontSize: '12px',
            lineHeight: '17px',
            fontWeight: 600,
            color: C.text,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
        }, item.name),
        health === 'ok' ? null : h(Badge, { text: t('health.' + health), tone: tone })),
        h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            flexWrap: 'wrap',
            fontSize: '10.5px',
            lineHeight: '15px',
            color: C.sub,
          },
        },
        h('span', {
          style: {
            color: item.flags && item.flags.versionBehind ? TONE.warn : C.sub,
            fontWeight: item.flags && item.flags.versionBehind ? 600 : 400,
            fontVariantNumeric: 'tabular-nums',
          },
        }, versionText),
        h('span', { style: { color: C.faint } }, '·'),
        h('span', null, item.category ? categoryLabel(item.category, props.locale) : t('category.none')),
        h('span', { style: { color: C.faint } }, '·'),
        h('span', {
          style: {
            color: item.flags && item.flags.stale ? TONE.warn : C.sub,
            fontWeight: item.flags && item.flags.stale ? 600 : 400,
          },
        }, daysText),
        h('span', { style: { color: C.faint } }, '·'),
        h('span', null, usageText),
        props.showTier && item.tier
          ? h('span', { style: { color: C.faint } }, '·')
          : null,
        props.showTier && item.tier
          ? h('span', { style: { color: tierColor(item.tier) } }, tierLabel(item.tier, props.locale))
          : null),
        primaryReason
          ? h('div', {
            style: {
              fontSize: '10.5px',
              lineHeight: '15px',
              color: health === 'ok' ? C.faint : tone,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            },
            title: (item.reasons || []).map(function (reason) {
              var full = reasonText(reason, t)
              if (reason && reason.evidence) full += '（' + reason.evidence + '）'
              /* 机器码不上屏：查不到词条时 reasonText 已经退成「其他原因」，这里不再补 [code]。 */
              return full
            }).join('\n') || primaryReason,
          }, primaryReason)
          : null)
      }

      /**
       * reasons 为空时的替代解释：只用行里已经摆出来的事实拼一句话。
       * 顺序按「最该处理」排：装不起来 > 被禁用 > 版本落后 > 久未更新 > 按用量归的档。
       * 注意最后一条才是档位解释 —— 它说明「为什么它在这一档」，而不是「它有问题」。
       */
      function explainText(item, t, locale) {
        var parts = []
        var flags = item.flags || {}
        if (flags.failed) parts.push(t('explain.failed'))
        else if (item.enabled === false) parts.push(t('explain.disabled'))
        else if (flags.versionBehind && item.installedVersion && item.latestVersion) {
          parts.push(t('explain.behind', { from: item.installedVersion, to: item.latestVersion }))
        }
        if (flags.stale && typeof item.daysSinceUpdate === 'number') {
          parts.push(t('explain.stale', { n: Math.round(item.daysSinceUpdate) }))
        }
        if (parts.length === 0) {
          if (item.tier) parts.push(t('explain.byUsage', { tier: tierLabel(item.tier, locale) }))
          else parts.push(t('explain.none'))
        }
        return parts.join('；')
      }

      /**
       * 原因码 → 人话。
       * 规矩：界面上不许出现 snake_case。数据侧给了 text 就用 text（那是权威解释），
       * 只有没给 text 的旧数据才走词条表；词条表也查不到，一律「其他原因」。
       */
      function reasonText(reason, t) {
        if (reason === null || reason === undefined) return ''
        if (typeof reason === 'string') return t('reason.code.' + reason) === 'reason.code.' + reason
          ? t('reason.unknown')
          : t('reason.code.' + reason)
        if (reason.text) return reason.text
        if (reason.code) {
          var key = 'reason.code.' + reason.code
          var label = t(key)
          return label === key ? t('reason.unknown') : label
        }
        return t('reason.unknown')
      }

      function tierDef(key) {
        for (var i = 0; i < TIERS.length; i += 1) {
          if (TIERS[i].key === key) return TIERS[i]
        }
        return null
      }

      function tierLabel(key, locale) {
        var def = tierDef(key)
        if (!def) return key
        return locale === 'en' ? def.en : def.zh
      }

      function tierColor(key) {
        var def = tierDef(key)
        return def ? def.color : C.faint
      }

      /**
       * 旧 host 的兼容层 —— 这一整块只为「进程里跑的还是旧模块」这个现实存在。
       *
       * 背景：host 代码改完不热更（ESM 按 URL 缓存，`set_plugin` 开关两次也不重新 import），
       * 而用户会话不能为了升级口径被中断。于是新旧 payload 必须都能画：
       *   · 新 host：payload.tiers（五档）+ item.hubGroup（七组）
       *   · 旧 host：payload.groups 就是五档（{tier,label,count}），item 没有 hubGroup、只有 category
       * 少任何一条都不能让筛选条整条消失 —— 那是主卖点，不是边角料。
       */

      /** 档位中文/英文标签 → 键。旧 host 的 groups 只有 label 可认（它还发老词「灭绝」）。 */
      function tierKeyByLabel(label) {
        if (typeof label !== 'string') return ''
        for (var i = 0; i < TIERS.length; i += 1) {
          if (TIERS[i].zh === label || TIERS[i].en === label || TIERS[i].key === label) return TIERS[i].key
          if (TIERS[i].aliasZh && TIERS[i].aliasZh === label) return TIERS[i].key
        }
        return ''
      }

      /**
       * 五档计数：三条路，从权威到兜底。
       *   ① payload.tiers —— 新 host，唯一权威形状
       *   ② payload.groups 里能认出 ≥2 个档位标签 —— 旧 host（它的 groups 就是五档维度）
       *   ③ 直接数 items[].tier —— 前两条都没有时，至少别让筛选失败
       * 判据取「≥2 个」而不是「≥1 个」：未来七组万一有一组叫「高频」，只认一个就会把七组误当五档。
       */
      function tierCountsOf(snap) {
        var out = {}
        if (!snap) return out
        var i
        if (Array.isArray(snap.tiers) && snap.tiers.length > 0) {
          for (i = 0; i < snap.tiers.length; i += 1) {
            var row = snap.tiers[i] || {}
            var key = tierDef(row.tier) ? row.tier : (tierDef(row.key) ? row.key : tierKeyByLabel(row.label))
            if (key) out[key] = pickNumber(row.count)
          }
          return out
        }
        var mapped = {}
        var hits = 0
        if (Array.isArray(snap.groups)) {
          for (i = 0; i < snap.groups.length; i += 1) {
            var group = snap.groups[i] || {}
            var gkey = tierDef(group.tier) ? group.tier
              : (tierDef(group.key) ? group.key : tierKeyByLabel(group.label))
            if (!gkey) continue
            mapped[gkey] = pickNumber(group.count)
            hits += 1
          }
        }
        if (hits >= 2) return mapped
        var counted = {}
        if (Array.isArray(snap.items)) {
          for (i = 0; i < snap.items.length; i += 1) {
            var item = snap.items[i]
            if (item && tierDef(item.tier)) counted[item.tier] = (counted[item.tier] || 0) + 1
          }
        }
        return counted
      }

      /**
       * 分类码 → 中文名。**这不是分组映射**：七组的映射在数据侧（分类映射.csv → hubGroup），
       * 插件侧一个字都不许自带。这里只是把 `browser` 这类分类码翻译成人话，
       * 用于「旧 host 没有 hubGroup 时按 category 分组」的退化路径。
       */
      var CATEGORY_ZH = {
        ui: '界面', fun: '趣味', theme: '主题', tools: '工具', session: '会话', usage: '用量',
        browser: '浏览器', vision: '视觉', docs: '文档', voice: '语音', wsl: 'WSL',
        model: '模型', memory: '记忆', skill: '技能', agi: 'AGI',
        workflow: '工作流', dev: '开发', security: '安全', git: 'Git',
        notify: '通知', remote: '远程', identity: '身份', market: '插件市场',
      }

      function categoryLabel(code, locale) {
        if (typeof code !== 'string' || code === '') return ''
        if (locale === 'en') return code
        return CATEGORY_ZH[code] || code
      }

      /**
       * 一条记录属于哪个七组。三种形态都要吃：
       *   ① hubGroup 对象 {key,label,order}（新 host / lead 写的 v1 镜像）
       *   ② hubGroup 中文字符串（数据侧只给名字）
       *   ③ 都没有 → 返回空 label（调用方按覆盖率决定要不要分段，**不编造分类**）
       * category 不在这里当分组用：23 个分类不等于 7 个组，硬凑只会分出一堆单条组。
       */
      function groupOfItem(item, locale) {
        var hub = item && item.hubGroup
        if (hub && typeof hub === 'object') {
          var k = typeof hub.key === 'string' && hub.key !== '' ? hub.key : ''
          var l = typeof hub.label === 'string' && hub.label !== '' ? hub.label : ''
          if (k || l) {
            return {
              key: k || 'hub:' + l,
              label: l || k,
              order: typeof hub.order === 'number' ? hub.order : 500,
              synthetic: false,
            }
          }
        }
        if (typeof hub === 'string' && hub !== '') {
          return { key: 'hub:' + hub, label: hub, order: 500, synthetic: true }
        }
        var cat = item && item.category
        if (typeof cat === 'string' && groupNameOrder(cat) > 0) {
          /* 少数镜像里把七组中文名塞进了 category —— 认，但只认七组名，别的分类码不算组。 */
          return { key: 'hub:' + cat, label: cat, order: groupNameOrder(cat), synthetic: true }
        }
        return { key: '__uncat', label: '', order: 900, synthetic: true }
      }

      /** 七组中文名 → 组序。顺序取自分组映射 CSV（`config.groupMapPath`），键就是数据里那个中文名。 */
      function groupNameOrder(label) {
        return HUB_GROUP_ORDER[label] || 0
      }

      /** 数据文件的读取状态 → 人话。查不到词条就退回「状态未知」，绝不把枚举原文甩给用户。 */
      function statusText(status, t) {
        var key = 'status.' + String(status)
        var label = t(key)
        return label === key ? t('status.unknown') : label
      }

      /* ─────────────────────── 第二块：收录池 ───────────────────────
         池子里的东西和「已装插件」不是一类：这里关心的是"值不值得占这个位"，
         所以这一块只用 空位/半空/有主 + 能装/不能装/未测 两套词，不借用健康度的话术。 */

      /** 收录池的档位：顺序就是"最该占的位"到"已经有人了"。 */
      var POOL_VACANCY_ZH = ['空位', '半空', '有主']

      /**
       * 芯片文案：**优先读池子 JSON 里的 labels**，读不到才退回词典。
       * 为什么要这样：scout 正在重算「空位」的真实含义（那 7 个其实都有 npm 条目），
       * 下一轮换文案只该改数据、不该改代码。形状不设死——扁平 {空位:'…'} 与
       * 嵌套 {vacancy:{空位:'…'}} 都认，另外认 key + '_label' 这种写法。
       */
      function poolLabelOf(pool, key, fallback) {
        var labels = pool && pool.labels
        if (!labels || typeof labels !== 'object') return fallback
        var hit = null
        if (typeof labels[key] === 'string') hit = labels[key]
        else if (labels.vacancy && typeof labels.vacancy[key] === 'string') hit = labels.vacancy[key]
        else if (labels.vacancy && typeof labels.vacancy[key + '_label'] === 'string') hit = labels.vacancy[key + '_label']
        return typeof hit === 'string' && hit !== '' ? hit : fallback
      }

      /** 文案带 {n} 就替换；不带就把数字补在后面（数据侧不必关心 UI 怎么拼）。 */
      function poolChipLabel(text, n) {
        var s = String(text)
        if (s.indexOf('{n}') !== -1) return s.replace(/\{n\}/g, String(n))
        return s + ' ' + n
      }

      /** 没有数据时的兜底键序（v3 池子的维度）。只在既无 chipOrder 又无 labels 时才用。 */
      var POOL_CHIP_FALLBACK_KEYS = ['all', '空位', '半空', '有主', 'installed']

      /**
       * 芯片键序：**先数据、后写死**。
       *   ① pool.chipOrder（生成侧显式给的顺序）
       *   ② pool.labels 的键序（v4 用它；同一个词常有两份键，如 dominant / 有主，按文案去重、先出现者赢）
       *   ③ 回退 POOL_CHIP_FALLBACK_KEYS（旧池文件没有 labels 时）
       * `all` 与 `installed` 两头固定保留：它们不依赖数据有没有这一档。
       */
      function poolChipKeys(pool) {
        var keys = []
        var seenKey = {}
        function push(key) {
          if (typeof key !== 'string' || key === '' || key === 'total') return
          if (seenKey[key] === true) return
          seenKey[key] = true
          keys.push(key)
        }
        push('all')
        var order = pool && Array.isArray(pool.chipOrder) ? pool.chipOrder : null
        var labels = pool && pool.labels && typeof pool.labels === 'object' ? pool.labels : null
        if (order && order.length > 0) {
          for (var i = 0; i < order.length; i += 1) push(order[i])
        } else if (labels) {
          /* 同一个词常有两份键（dominant / 有主，或 all / 全部），按文案去重、先出现者赢。
           * all 与 installed 的文案先占位，免得「全部」「已装」被当成新档位再出一枚。 */
          var seenText = {}
          function seed(text) {
            if (typeof text === 'string' && text !== '') seenText[text.replace(/\s+/g, ' ').trim()] = true
          }
          seed(labels.all)
          seed(labels.installed)
          for (var k in labels) {
            if (!Object.prototype.hasOwnProperty.call(labels, k)) continue
            if (k === 'all' || k === 'installed') continue
            var text = labels[k]
            if (text && typeof text === 'object') {
              /* 嵌套形状 {vacancy:{空位:'空位 {n}'}}：键在里层 */
              for (var inner in text) {
                if (!Object.prototype.hasOwnProperty.call(text, inner)) continue
                if (typeof text[inner] !== 'string') continue
                var innerText = text[inner].replace(/\s+/g, ' ').trim()
                if (innerText !== '' && seenText[innerText] === true) continue
                if (innerText !== '') seenText[innerText] = true
                push(inner)
              }
              continue
            }
            if (typeof text !== 'string') continue
            var dedupe = text.replace(/\s+/g, ' ').trim()
            if (dedupe !== '' && seenText[dedupe] === true) continue
            if (dedupe !== '') seenText[dedupe] = true
            push(k)
          }
        } else {
          for (var j = 0; j < POOL_CHIP_FALLBACK_KEYS.length; j += 1) push(POOL_CHIP_FALLBACK_KEYS[j])
        }
        push('installed')
        return keys
      }

      /** 芯片计数：先读池子 counts 的各个桶（v4 是顶层 + byIncumbency/byBucket，v3 是 byVacancy），
       *  再退回 panel 的 pool 摘要块。取不到就是 0（照常显示、只变淡）。 */
      function poolChipCount(pool, summary, key) {
        var counts = pool && pool.counts && typeof pool.counts === 'object' ? pool.counts : null
        if (key === 'all') {
          var total = counts ? pickNumber(counts.total) : 0
          if (total > 0) return total
          var fromSummary = pickNumber(summary && summary.total)
          if (fromSummary > 0) return fromSummary
          return pool && Array.isArray(pool.items) ? pool.items.length : 0
        }
        if (key === 'installed') {
          var inst = counts ? pickNumber(counts.installed) : 0
          return inst > 0 ? inst : pickNumber(summary && summary.installed)
        }
        if (counts) {
          if (Number.isFinite(counts[key])) return Number(counts[key])
          var buckets = ['byVacancy', 'byIncumbency', 'byBucket']
          for (var i = 0; i < buckets.length; i += 1) {
            var bucket = counts[buckets[i]]
            if (bucket && Number.isFinite(bucket[key])) return Number(bucket[key])
          }
        }
        if (summary && summary.vacancy && summary.vacancy[key] !== undefined) return pickNumber(summary.vacancy[key])
        return pickNumber(summary && summary[key])
      }

      /** 词典里有的键用词典，未知键直接把键名显示出来——**宁可显示一个陌生的词，也不要显示空白**。 */
      function poolChipFallbackLabel(key, t) {
        if (key === 'all') return t('pool.all')
        if (key === 'installed') return t('pool.installed')
        if (key === '空位' || key === '半空' || key === '有主') return t('pool.vacancy.' + key)
        return String(key)
      }

      /** 池里的一行：名字 · 版本 · 领域 · 一句话 · witness（斜体小字）· 右侧两个标。 */
      function PoolRow(props) {
        var item = props.item || {}
        var t = props.t
        var locale = props.locale

        var installedTag = item.installed
          ? h('span', {
            style: {
              fontSize: '9.5px',
              lineHeight: '14px',
              padding: '0 5px',
              borderRadius: '999px',
              border: '1px solid ' + C.border,
              color: C.sub,
              whiteSpace: 'nowrap',
            },
          }, t('pool.installedTag'))
          : null

        /* installable 三态：true / false / null(未测)。null 必须显式写「未测」，
           既不能画成"不能装"，也不能留空 —— 少一个标，用户就会自己脑补成 false。 */
        var state = item.installable === true ? 'yes' : item.installable === false ? 'no' : 'unknown'
        var markStyle = {
          fontSize: '9.5px',
          lineHeight: '14px',
          padding: '0 5px',
          borderRadius: '999px',
          border: '1px solid ' + (state === 'yes' ? TONE.ok : state === 'no' ? TONE.bad : C.border),
          color: state === 'yes' ? TONE.ok : state === 'no' ? TONE.bad : C.faint,
          background: state === 'unknown' ? 'transparent' : (state === 'yes' ? 'rgba(46,160,67,0.10)' : 'rgba(229,72,77,0.10)'),
          whiteSpace: 'nowrap',
        }
        var mark = h('span', {
          style: markStyle,
          title: t('pool.installable.' + state + 'Hint'),
        }, t('pool.installable.' + state))

        var metaParts = []
        if (item.version) metaParts.push(String(item.version))
        if (item.domain) metaParts.push(String(item.domain))
        var vacancyTone = item.vacancy === '空位' ? TONE.ok : item.vacancy === '有主' ? C.faint : C.sub

        return h('div', {
          style: {
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
            padding: '6px 10px',
            borderTop: '1px solid ' + C.border,
          },
        },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0, flex: '1 1 auto' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flexWrap: 'wrap' } },
            h('span', {
              style: {
                fontSize: '11.5px',
                lineHeight: '17px',
                fontWeight: 600,
                color: C.text,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: '100%',
                userSelect: 'text',
              },
              title: item.name,
            }, String(item.name || '')),
            item.vacancy && String(item.vacancy) !== 'null'
              ? h('span', { style: { fontSize: '9.5px', lineHeight: '14px', color: vacancyTone, whiteSpace: 'nowrap' } }, POOL_VACANCY_ZH.indexOf(item.vacancy) === -1 ? String(item.vacancy) : t('pool.vacancy.' + item.vacancy).replace(' {n}', ''))
              : null,
            installedTag),
          metaParts.length > 0
            ? h('div', {
              style: {
                fontSize: '10px',
                lineHeight: '15px',
                color: C.faint,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
            }, metaParts.join(' · '))
            : null,
          item.oneLiner
            ? h('div', { style: { fontSize: '10.5px', lineHeight: '15px', color: C.sub } }, String(item.oneLiner))
            : null,
          /* witness = 它承诺"翻绿"的判据。用斜体小字，和用途区分开：用途是承诺，witness 是验法。 */
          item.witness
            ? h('div', {
              style: {
                fontSize: '9.5px',
                lineHeight: '14px',
                color: C.faint,
                fontStyle: 'italic',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
              title: t('pool.witness', { text: item.witness }),
            }, 'witness · ' + String(item.witness))
            : null),
        h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px', flex: '0 0 auto' } }, mark))
      }

      /** 池子这一块：折叠头 + 五枚恒定芯片 + 行列表 + 自己的降级说明。 */
      function PoolSection(props) {
        var t = props.t
        var locale = props.locale
        var pool = props.pool || null
        var summary = props.summary || null
        var open = props.open === true
        var filter = props.filter || 'all'
        var items = pool && Array.isArray(pool.items) ? pool.items : []
        var status = pool ? String(pool.status || 'unknown') : 'missing'

        var counts = {
          all: pickNumber(summary && summary.total) || items.length,
          installed: pickNumber(summary && summary.installed),
          空位: pickNumber(summary && summary.vacancy && summary.vacancy.空位),
          半空: pickNumber(summary && summary.vacancy && summary.vacancy.半空),
          有主: pickNumber(summary && summary.vacancy && summary.vacancy.有主),
          none: 0,
        }

        var filtered = items.filter(function (item) {
          if (filter === 'all') return true
          if (filter === 'installed') return item.installed === true
          /* 键可能是 v4 的 bucket（dominant/fragmented/…），也可能是 v3 的 vacancy（空位/半空/有主）。 */
          return item.bucket === filter || item.incumbency === filter || item.vacancy === filter
        })

        /* 五枚恒定可见（0 就淡色，不隐藏）：上次「空组不渲染」的教训。
         * 键与文案一律**跟着数据走**（v4 的 counts 里是 dominant/fragmented/thin/none，
         * 没有「空位/半空/有主」了）：写死键的话，数据一升级这一排就变成空的。 */
        var chipDefs = poolChipKeys(pool).map(function (key) {
          return {
            key: key,
            label: poolChipLabel(poolLabelOf(pool, key, poolChipFallbackLabel(key, t)), poolChipCount(pool, summary, key)),
            count: poolChipCount(pool, summary, key),
          }
        })
        var chips = chipDefs.map(function (def) {
          var style = chipStyle(filter === def.key)
          if (def.count === 0) style = Object.assign({}, style, { opacity: 0.55, color: C.faint })
          return h('button', {
            type: 'button',
            key: 'p-' + def.key,
            style: style,
            title: def.count === 0 ? t('filter.emptyTier') : null,
            onClick: function () { props.onFilter(def.key) },
          }, def.label)
        })

        var head = h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 10px',
            background: C.bg1,
            borderTop: '1px solid ' + C.border,
            borderBottom: '1px solid ' + C.border,
            cursor: 'pointer',
            userSelect: 'none',
          },
          onClick: function () { props.onToggle() },
        },
        h('span', { style: { fontSize: '9px', color: C.faint, width: '9px' } }, open ? '▾' : '▸'),
        h('span', { style: { fontSize: '11.5px', fontWeight: 600, color: C.text } }, t('pool.title')),
        h('span', { style: { fontSize: '10px', color: C.faint, fontVariantNumeric: 'tabular-nums' } }, t('pool.count', { n: counts.all })),
        h('span', { style: { flex: '1 1 auto' } }),
        h('span', { style: { fontSize: '9.5px', color: C.faint } }, open ? t('pool.collapse') : t('pool.expand')))

        if (!open) return h('div', { style: { flex: '0 0 auto' } }, head)

        var body
        if (status !== 'ok') {
          /* 池子坏了只影响这一块：上面已装插件照常。 */
          var isMissing = status === 'missing'
          body = h('div', {
            style: {
              margin: '8px 10px',
              padding: '8px 9px',
              borderRadius: '8px',
              border: '1px dashed ' + C.border,
              background: 'transparent',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
            },
          },
          h('div', { style: { fontSize: '11px', fontWeight: 600, color: C.text } }, t('pool.degraded', { status: statusText(status, t) })),
          h('div', { style: { fontSize: '10.5px', lineHeight: '15px', color: C.sub } },
            isMissing ? t('pool.missing') : String(pool.reason || '')),
          pool && pool.hint
            ? h('div', { style: { fontSize: '9.5px', lineHeight: '14px', color: C.faint, userSelect: 'text' } }, String(pool.hint))
            : null)
        } else if (filtered.length === 0) {
          body = h('div', { style: { padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: '3px' } },
            h('div', { style: { fontSize: '11.5px', fontWeight: 600, color: C.text } }, t('pool.empty')),
            h('div', { style: { fontSize: '10.5px', lineHeight: '15px', color: C.sub } }, t('pool.emptyFilter')))
        } else {
          var limit = pickNumber(props.limit) || 40
          var shown = filtered.slice(0, limit)
          body = [h('div', {
            key: 'p-chips',
            style: { display: 'flex', gap: '5px', flexWrap: 'wrap', padding: '7px 10px 6px' },
          }, chips)]
          body.push(h('div', { style: { display: 'flex', flexDirection: 'column', maxHeight: '300px', overflowY: 'auto', overflowX: 'hidden' } },
            shown.map(function (item, index) {
              return h(PoolRow, { key: 'p-' + String(item.name) + '-' + index, item: item, t: t, locale: locale })
            })))
          if (filtered.length > shown.length) {
            body.push(h('div', { style: { padding: '6px 10px 8px' } },
              h('button', {
                type: 'button',
                style: buttonStyle(false, false),
                onClick: function () { props.onMore() },
              }, t('pool.more', { n: filtered.length - shown.length }))))
          }
        }

        return h('div', { style: { flex: '0 0 auto', display: 'flex', flexDirection: 'column' } }, head, body)
      }

      /** 降级卡片：数据文件读不到时，把「为什么」和「怎么办」摆在脸上。 */
      function DegradedCard(props) {
        var snap = props.snap
        var t = props.t
        var status = snap.status
        var titleKey = 'degraded.' + status + '.title'
        var descKey = 'degraded.' + status + '.desc'
        var title = t(titleKey)
        var desc = t(descKey)
        var contractOpenState = React.useState(false)
        var contractOpen = contractOpenState[0]
        var setContractOpen = contractOpenState[1]

        var contract = snap.contract || {}
        var topLevel = contract.topLevel || []
        var itemFields = contract.itemFields || []

        return h('div', {
          style: {
            margin: '10px',
            padding: '10px 11px',
            borderRadius: '8px',
            border: '1px solid ' + TONE.warn,
            background: 'rgba(201,130,26,0.09)',
            display: 'flex',
            flexDirection: 'column',
            gap: '7px',
          },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h('span', {
            style: {
              display: 'inline-flex',
              width: '16px',
              height: '16px',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '999px',
              background: TONE.warn,
              color: '#fff',
              fontSize: '11px',
              fontWeight: 700,
              flex: '0 0 auto',
            },
          }, '!'),
          h('span', { style: { fontSize: '12.5px', fontWeight: 600, color: C.text } }, title)),
        h('div', { style: { fontSize: '11px', lineHeight: '16px', color: C.sub } }, desc),

        field(t('degraded.reason'), snap.reason || '—', C.text),
        snap.file && snap.file.exists
          ? h('div', { style: { fontSize: '10px', color: C.faint } },
            formatBytes(snap.file.size) + (snap.file.mtimeMs ? ' · ' + formatDateTime(snap.file.mtimeMs) : ''))
          : null,
        snap.hint ? field(t('degraded.hint'), snap.hint, C.sub) : null,

        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h('button', {
            type: 'button',
            style: buttonStyle(true, props.busy),
            disabled: props.busy,
            onClick: props.onRefresh,
            title: t('degraded.recheckTip'),
          }, props.busy ? t('degraded.checking') : t('degraded.recheck')),
          h('button', {
            type: 'button',
            style: buttonStyle(false, false),
            onClick: function () { setContractOpen(!contractOpen) },
          }, contractOpen ? t('degraded.contractHide') : t('degraded.contract'))),

        contractOpen
          ? h('div', {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              paddingTop: '4px',
              borderTop: '1px dashed ' + C.border,
            },
          },
          h('div', { style: { fontSize: '10.5px', color: C.faint } }, t('degraded.contractTop')),
          h('code', {
            style: { fontSize: '10.5px', lineHeight: '16px', color: C.sub, wordBreak: 'break-all', userSelect: 'text' },
          }, 'schemaVersion: ' + (contract.schemaVersion === undefined ? '?' : contract.schemaVersion) + ' · ' + topLevel.join(', ')),
          h('div', { style: { fontSize: '10.5px', color: C.faint, marginTop: '2px' } }, t('degraded.contractItem')),
          h('code', {
            style: { fontSize: '10.5px', lineHeight: '16px', color: C.sub, wordBreak: 'break-all', userSelect: 'text' },
          }, itemFields.join(', ')))
          : null,

        h('div', { style: { fontSize: '10px', color: C.faint } },
          t('degraded.time', { time: formatDateTime(snap.readAtMs) || '—' })))
      }

      /** 「标签 + 值」一行块。 */
      function field(label, value, color) {
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '1px' } },
          h('span', { style: { fontSize: '10.5px', color: C.faint } }, label),
          h('span', { style: { fontSize: '11px', lineHeight: '16px', color: color, userSelect: 'text' } }, value))
      }

      /** 面板主体（真的在跑的组件）。 */
      function Body(props) {
        var t = typeof props.t === 'function' ? props.t : function (key, params) { return zh[key] || key }
        var locale = props.locale || 'zh'

        var snapState = React.useState(null)
        var snap = snapState[0]
        var setSnap = snapState[1]

        var loadingState = React.useState(true)
        var loading = loadingState[0]
        var setLoading = loadingState[1]

        var busyState = React.useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]

        var errorState = React.useState('')
        var error = errorState[0]
        var setError = errorState[1]

        var filterState = React.useState('all')
        var filter = filterState[0]
        var setFilter = filterState[1]

        var queryState = React.useState('')
        var query = queryState[0]
        var setQuery = queryState[1]

        var issuesState = React.useState(false)
        var issuesOnly = issuesState[0]
        var setIssuesOnly = issuesState[1]

        var limitState = React.useState(PAGE)
        var limit = limitState[0]
        var setLimit = limitState[1]

        var warnOpenState = React.useState(false)
        var warnOpen = warnOpenState[0]
        var setWarnOpen = warnOpenState[1]

        var aliveState = React.useState(true)

        /* ── 第二块（收录池）自己的状态：单独取数、单独折叠、单独筛选 ── */
        var poolState = React.useState(null)
        var pool = poolState[0]
        var setPool = poolState[1]

        var poolOpenState = React.useState(true)
        var poolOpen = poolOpenState[0]
        var setPoolOpen = poolOpenState[1]

        var poolFilterState = React.useState('all')
        var poolFilter = poolFilterState[0]
        var setPoolFilter = poolFilterState[1]

        var poolLimitState = React.useState(POOL_PAGE)
        var poolLimit = poolLimitState[0]
        var setPoolLimit = poolLimitState[1]

        function load() {
          var cancelled = false
          setLoading(true)
          getPanel()
            .then(function (value) {
              if (cancelled) return
              setSnap(value)
              setError('')
            })
            .catch(function (cause) {
              if (cancelled) return
              setError(String((cause && cause.message) || cause))
            })
            .then(function () {
              if (cancelled) return
              setLoading(false)
            })
          /* 池子失败不抛：那一块自己会显示「读不到」，上面已装插件不受影响。 */
          getPool()
            .then(function (value) {
              if (cancelled) return
              setPool(value)
            })
            .catch(function (cause) {
              if (cancelled) return
              setPool({ status: 'unreadable', reason: String((cause && cause.message) || cause), hint: null, items: [] })
            })
          return function () { cancelled = true }
        }

        function refresh() {
          setBusy(true)
          postRefresh()
            .then(function (value) {
              setSnap(value)
              setError('')
            })
            .catch(function (cause) {
              setError(String((cause && cause.message) || cause))
            })
            .then(function () {
              setBusy(false)
              setLoading(false)
            })
          getPool()
            .then(function (value) { setPool(value) })
            .catch(function (cause) {
              setPool({ status: 'unreadable', reason: String((cause && cause.message) || cause), hint: null, items: [] })
            })
        }

        React.useEffect(function () {
          var cancel = load()
          return function () { cancel() }
        }, [])

        /* 自动跟随：数据文件重新生成后，面板不用手点也能跟上。
           host 侧按 (mtime,size) 缓存，文件没变时这次轮询几乎不花代价。 */
        React.useEffect(function () {
          var timer = setInterval(function () {
            try {
              if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
            } catch { /* 取不到可见性就照常轮询 */ }
            getPanel()
              .then(function (value) {
                setSnap(value)
                setError('')
              })
              .catch(function () { /* 自动重读失败不弹错：留手动刷新去暴露 */ })
            getPool()
              .then(function (value) { setPool(value) })
              .catch(function () { /* 池子自动重读失败同理：不打断已装插件那块 */ })
          }, 45000)
          return function () { clearInterval(timer) }
        }, [])

        var items = snap && Array.isArray(snap.items) ? snap.items : []
        var stats = snap && snap.stats ? snap.stats : { installed: 0, healthy: 0, outdated: 0, failed: 0, stale: 0, unclassified: 0 }

        var filtered = React.useMemo(function () {
          var needle = query.trim().toLowerCase()
          return items.filter(function (item) {
            if (filter === 'unclassified' && item.tier !== null) return false
            if (filter !== 'all' && filter !== 'unclassified' && item.tier !== filter) return false
            if (issuesOnly && item.health === 'ok') return false
            if (needle !== '') {
              var haystack = String(item.name || '') + ' ' + String(item.category || '')
              if (haystack.toLowerCase().indexOf(needle) === -1) return false
            }
            return true
          })
        }, [items, filter, issuesOnly, query])

        var shown = filtered.slice(0, limit)

        /* 第二块：收录池。折叠、默认展开、五枚芯片恒定可见、独立降级。
           摘要数走 panel 的 pool 块（host 从同一份 pool 文件投影）；行数据走 /pool。
           定义在这里是为了让「已装数据降级」的那两个分支也能把它挂上 ——
           上面那块坏了不代表池子没得看。 */
        function renderPool() {
          return h(PoolSection, {
            t: t,
            locale: locale,
            pool: pool,
            summary: snap && snap.pool ? snap.pool : null,
            open: poolOpen,
            filter: poolFilter,
            limit: poolLimit,
            onToggle: function () { setPoolOpen(!poolOpen) },
            onFilter: function (key) { setPoolFilter(key); setPoolLimit(POOL_PAGE) },
            onMore: function () { setPoolLimit(poolLimit + POOL_PAGE) },
          })
        }

        /* 头部 */
        var generatedAtMs = snap && typeof snap.generatedAtMs === 'number' ? snap.generatedAtMs : 0
        var ageText = ''
        var staleDays = 0
        if (generatedAtMs > 0) {
          var ageMinutes = Math.max(0, Math.floor((Date.now() - generatedAtMs) / 60000))
          staleDays = ageMinutes / (60 * 24)
          if (ageMinutes < 60) ageText = t('generated.age', { n: ageMinutes })
          else if (ageMinutes < 60 * 24) ageText = t('generated.ageHour', { n: Math.floor(ageMinutes / 60) })
          else ageText = t('generated.ageDay', { n: Math.floor(ageMinutes / (60 * 24)) })
        }
        /* 数据过期提醒：体检 JSON 由另一套脚本产出，写出来之后没人重跑，四个计数卡会一直
           「健康/待更新 0」地活着。面板必须自己说出这份数据多旧，否则看着准、其实过期。 */
        var staleNote = staleDays >= 3 ? t('generated.staleNote', { n: Math.floor(staleDays) }) : ''

        var header = h('div', {
          style: {
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
            padding: '9px 10px 7px',
            borderBottom: '1px solid ' + C.border,
            flex: '0 0 auto',
          },
        },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 auto' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            h('span', { style: { fontSize: '13px', fontWeight: 600, color: C.text } }, t('header.title'))),
          h('div', {
            style: {
              fontSize: '10.5px',
              lineHeight: '15px',
              color: staleNote ? TONE.warn : C.faint,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            },
            title: snap
              ? [
                String(snap.dataPath || ''),
                snap.generatedAt ? t('generated.at', { time: formatDateTime(generatedAtMs) }) : null,
                snap.market && snap.market.source ? t('market.tip', { source: snap.market.source }) : null,
              ].filter(Boolean).join('\n')
              : '',
          },
          snap && snap.status === 'ok'
            ? [
              /* 文件时刻 = 数据是什么时候写出来的；读取时刻 = 面板手里的这份是什么时候读的。
                 两个都给人看，用户才能判断"我手上这份是不是旧的"。 */
              staleNote || null,
              ageText || null,
              snap.file && snap.file.mtimeMs ? t('meta.fileAt', { time: formatDateTime(snap.file.mtimeMs) }) : null,              snap.readAtMs ? t('meta.readAt', { time: formatDateTime(snap.readAtMs) }) : null,
              snap.market && snap.market.total
                ? (snap.market.updated
                  ? t('market.line', { total: snap.market.total, updated: snap.market.updated })
                  : t('market.total', { total: snap.market.total }))
                : null,
            ].filter(Boolean).join(' · ')
            : (snap ? statusText(snap.status, t) : '—'))),
        /* 降级时右上角不再出现「刷新」：卡片里那个「重新读取」是同一件诉求，
           两个按钮并排只会让用户猜差别。正常态才需要头部这个入口。 */
        !snap || snap.status === 'ok'
          ? h('button', {
            type: 'button',
            style: buttonStyle(true, busy),
            disabled: busy,
            onClick: refresh,
            title: t('refresh.tip'),
          }, busy ? t('refreshing') : t('refresh'))
          : null)

        /* 取数失败（连不上自己的 host） */
        if (error !== '' && snap === null) {
          return h('div', { style: rootStyle },
            header,
            h('div', {
              style: {
                margin: '10px',
                padding: '10px 11px',
                borderRadius: '8px',
                border: '1px solid ' + C.danger,
                background: 'rgba(229,72,77,0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '7px',
              },
            },
            h('div', { style: { fontSize: '12.5px', fontWeight: 600, color: C.text } }, t('loadFailed', { message: '' }).replace('：', '')),
            h('div', { style: { fontSize: '11px', lineHeight: '16px', color: C.sub, userSelect: 'text' } }, error),
            h('div', null, h('button', {
              type: 'button',
              style: buttonStyle(false, false),
              onClick: refresh,
            }, t('retry')))))
        }

        /* 降级 */
        if (snap !== null && snap.status !== 'ok') {
          return h('div', { style: rootStyle },
            header,
            h('div', { style: { flex: '1 1 auto', overflowY: 'auto', minHeight: 0 } },
              h(DegradedCard, { snap: snap, t: t, busy: busy, onRefresh: refresh }),
              /* 上面那块读不到，不代表池子也没得看：池子是另一个文件。 */
              renderPool()))
        }

        /* 空数据 */
        if (snap !== null && items.length === 0) {
          return h('div', { style: rootStyle },
            header,
            h('div', { style: { padding: '18px 12px', display: 'flex', flexDirection: 'column', gap: '5px' } },
              h('div', { style: { fontSize: '12px', fontWeight: 600, color: C.text } }, t('empty.installed')),
              h('div', { style: { fontSize: '11px', lineHeight: '16px', color: C.sub } }, t('empty.installedDesc')),
              h('div', { style: { fontSize: '10px', color: C.faint, userSelect: 'text', wordBreak: 'break-all' } }, String(snap.dataPath || ''))))
        }

        if (loading && snap === null) {
          return h('div', { style: rootStyle },
            header,
            h('div', { style: { padding: '18px 12px', fontSize: '11px', color: C.sub } }, t('refreshing')))
        }

        /* 计数卡 */
        var counters = h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '6px',
            padding: '8px 10px 0',
            flex: '0 0 auto',
          },
        },
        h(StatCard, { label: t('stat.installed'), value: stats.installed, tone: C.accent }),
        h(StatCard, {
          label: t('stat.healthy'),
          value: stats.healthy,
          tone: TONE.ok,
          title: t('stat.healthyHint', { rule: '已装 − 失败 − 禁用' }),
          hint: pickNumber(stats.disabled) > 0 ? t('stat.disabledHint', { n: pickNumber(stats.disabled) }) : null,
        }),
        h(StatCard, {
          label: t('stat.outdated'),
          value: stats.outdated,
          tone: stats.outdated > 0 ? TONE.warn : C.sub,
          hint: stats.stale > 0 ? t('stat.hint', { n: stats.stale }) : null,
        }),
        h(StatCard, { label: t('stat.failed'), value: stats.failed, tone: stats.failed > 0 ? TONE.bad : C.sub }))

        /* 分层筛选 */
        var chips = [h('button', {
          type: 'button',
          key: 'all',
          style: chipStyle(filter === 'all'),
          onClick: function () { setFilter('all') },
        }, t('filter.all') + ' ' + pickNumber(stats.installed))]

        /* 档位计数只在渲染时算一次：三条取数路径的细节都在 tierCountsOf() 里。 */
        var tierCounts = tierCountsOf(snap)
        for (var i = 0; i < TIERS.length; i += 1) {
          ;(function (tier) {
            /* 频段计数走 tierCountsOf()：新 host 读 payload.tiers；旧 host（未重启，groups 就是五档）
             * 从 groups 回收；两条都没有就直接数 items[].tier。
             * 五枚常驻（0 也画，淡色）：档位是这个面板的主轴，少一枚等于告诉用户「这一档不存在」。
             * 七组的组头仍然遵守「空组不渲染」。 */
            var count = pickNumber(tierCounts[tier.key])
            var chipStyleForTier = chipStyle(filter === tier.key)
            if (count === 0) chipStyleForTier = Object.assign({}, chipStyleForTier, { opacity: 0.55, color: C.faint })
            /* 「可清理」这一档必须当场说清它不是生物学灭绝：同一个词两个意思，用户会误解。 */
            var chipTitle = count === 0 ? t('filter.emptyTier') : null
            if (tier.key === 'extinct') chipTitle = chipTitle ? chipTitle + '\n' + t('filter.extinctNote') : t('filter.extinctNote')
            chips.push(h('button', {
              type: 'button',
              key: tier.key,
              style: chipStyleForTier,
              title: chipTitle,
              onClick: function () { setFilter(tier.key) },
            }, tierLabel(tier.key, locale) + ' ' + count))
          })(TIERS[i])
        }
        if (pickNumber(stats.unclassified) > 0) {
          chips.push(h('button', {
            type: 'button',
            key: 'unclassified',
            style: chipStyle(filter === 'unclassified'),
            onClick: function () { setFilter('unclassified') },
          }, t('filter.unclassified') + ' ' + pickNumber(stats.unclassified)))
        }
        chips.push(h('button', {
          type: 'button',
          key: 'issues',
          style: chipStyle(issuesOnly),
          onClick: function () { setIssuesOnly(!issuesOnly) },
        }, t('filter.issues')))

        var toolbar = h('div', {
          style: { display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px 10px 6px', flex: '0 0 auto' },
        },
        h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } }, chips),
        h('input', {
          type: 'search',
          value: query,
          placeholder: t('search.placeholder'),
          onChange: function (event) { setQuery(event.target.value); setLimit(PAGE) },
          style: {
            width: '100%',
            boxSizing: 'border-box',
            padding: '4px 8px',
            borderRadius: '8px',
            border: '1px solid ' + C.border,
            background: 'transparent',
            color: 'inherit',
            font: 'inherit',
            fontSize: '11.5px',
            lineHeight: '17px',
            outline: 'none',
          },
        }))

        /* 数据提醒 */
        var warnings = snap && Array.isArray(snap.warnings) ? snap.warnings : []
        var warnBar = warnings.length === 0 ? null : h('div', {
          style: {
            margin: '0 10px 6px',
            padding: '5px 8px',
            borderRadius: '8px',
            border: '1px dashed ' + C.border,
            background: C.bg1,
            fontSize: '10.5px',
            lineHeight: '15px',
            color: C.sub,
            flex: '0 0 auto',
          },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { flex: '1 1 auto' } }, '⚠ ' + t('warnings.n', { n: warnings.length })),
          h('button', {
            type: 'button',
            style: Object.assign(buttonStyle(false, false), { padding: '0 6px', fontSize: '10.5px', lineHeight: '16px' }),
            onClick: function () { setWarnOpen(!warnOpen) },
          }, warnOpen ? t('warnings.hide') : t('warnings.toggle'))),
        warnOpen
          ? h('div', { style: { marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' } },
            warnings.map(function (warning, index) {
              return h('div', { key: index, style: { userSelect: 'text' } }, '· ' + warning)
            }))
          : null)

        /* 列表：七组分段（组头 sticky）还是平铺，由「hub 覆盖率」自动决定。
           · 新 host：每条都有 hubGroup（对象或中文串）→ 覆盖率 1 → 七组分段
           · 旧 host：hubGroup 一个都没有，只有 category（23 个分类、一半是单条）
             → 覆盖率 ≈0 → **平铺 + 一行说明**。
             按 category 硬分会分出 21 个组（多数只有 1 条），比平铺更难看；
             而「未分组 36」这种标题会让用户以为数据坏了。宁可少一层结构，不撒一个假结构。
           门槛 0.6：一半以上的记录认得出七组名，分段才是有意义的。 */
        var groupMeta = {}
        var groupsArr = snap && Array.isArray(snap.groups) ? snap.groups : []
        for (var gm = 0; gm < groupsArr.length; gm += 1) {
          var gDef = groupsArr[gm]
          if (!gDef || typeof gDef.key !== 'string') continue
          groupMeta[gDef.key] = gDef
        }

        var hubHits = 0
        for (var hh = 0; hh < shown.length; hh += 1) {
          if (groupOfItem(shown[hh], locale).label !== '') hubHits += 1
        }
        var hubCoverage = shown.length === 0 ? 0 : hubHits / shown.length
        var canSegment = filter === 'all' && !issuesOnly && hubCoverage >= 0.6

        function rowOf(item, showTier) {
          return h(PluginRow, {
            key: item.name,
            item: item,
            t: t,
            locale: locale,
            showTier: showTier,
          })
        }

        var compatNote = h('div', {
          key: 'g-compat',
          style: {
            padding: '4px 10px',
            fontSize: '10px',
            lineHeight: '15px',
            color: C.faint,
            background: C.bg1,
            borderBottom: '1px solid ' + C.border,
          },
        }, t('group.compat'))

        var listBody
        if (shown.length === 0) {
          listBody = h('div', { style: { padding: '18px 12px', display: 'flex', flexDirection: 'column', gap: '4px' } },
            h('div', { style: { fontSize: '12px', fontWeight: 600, color: C.text } }, t('empty.title')),
            h('div', { style: { fontSize: '11px', lineHeight: '16px', color: C.sub } }, t('empty.desc')))
        } else if (canSegment) {
          var seenGroups = []
          var buckets = {}
          for (var si = 0; si < shown.length; si += 1) {
            var it = shown[si]
            var gk = groupOfItem(it, locale).key
            if (!buckets[gk]) {
              buckets[gk] = []
              seenGroups.push(gk)
            }
            buckets[gk].push(it)
          }
          /* 组序：数据文件自报的 groups[].order 优先，其次七组写死的顺序，未知组垫底。 */
          seenGroups.sort(function (a, b) {
            var oa = groupMeta[a] && typeof groupMeta[a].order === 'number' ? groupMeta[a].order : 900
            var ob = groupMeta[b] && typeof groupMeta[b].order === 'number' ? groupMeta[b].order : 900
            return oa - ob
          })
          listBody = []
          for (var gi = 0; gi < seenGroups.length; gi += 1) {
            ;(function (gk) {
              var meta = groupMeta[gk] || null
              var label = meta && meta.label ? meta.label : gk.replace(/^hub:/, '')
              if (label === '' || gk === '__uncat') label = t('group.ungrouped')
              listBody.push(h('div', {
                key: 'g-' + gk,
                style: {
                  position: 'sticky',
                  top: 0,
                  zIndex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '3px 10px',
                  background: C.bg1,
                  borderTop: '1px solid ' + C.border,
                  borderBottom: '1px solid ' + C.border,
                  fontSize: '10.5px',
                  lineHeight: '16px',
                  color: C.sub,
                },
              },
              h('span', { style: { fontWeight: 600, color: C.text } }, label),
              h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, String(buckets[gk].length)),
              meta && typeof meta.marketCount === 'number'
                ? h('span', { style: { color: C.faint } }, '· ' + t('group.market', { n: meta.marketCount }))
                : null,
              h('span', { style: { flex: '1 1 auto' } })))
              for (var ri = 0; ri < buckets[gk].length; ri += 1) {
                var rowItem = buckets[gk][ri]
                listBody.push(h(PluginRow, {
                  key: 'g-' + gk + '-' + rowItem.name,
                  item: rowItem,
                  t: t,
                  locale: locale,
                  showTier: true,
                }))
              }
            })(seenGroups[gi])
          }
        } else {
          var flat = shown.map(function (item) { return rowOf(item, filter === 'all') })
          var missing = shown.length - hubHits
          listBody = filter === 'all' && !issuesOnly && missing > 0 ? [compatNote].concat(flat) : flat
        }

        var list = h('div', {
          style: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto', overflowX: 'hidden' },
        },
        listBody,
        filtered.length > shown.length
          ? h('div', { style: { padding: '8px 10px' } },
            h('button', {
              type: 'button',
              style: buttonStyle(false, false),
              onClick: function () { setLimit(limit + PAGE) },
            }, t('more', { n: filtered.length - shown.length })))
          : null)

        /* 页脚 */
        var footer = h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 10px',
            borderTop: '1px solid ' + C.border,
            fontSize: '10px',
            lineHeight: '15px',
            color: C.faint,
            flex: '0 0 auto',
          },
        },
        h('span', null, t('footer.count', { n: filtered.length }) + ' · ' + t('footer.sorted')),
        h('span', { style: { flex: '1 1 auto' } }),
        error !== ''
          ? h('span', { style: { color: TONE.warn, maxWidth: '55%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: error }, error)
          : null)

        return h('div', { style: rootStyle }, header, counters, toolbar, warnBar, list, renderPool(), footer)
      }

      var rootStyle = {
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: '100%',
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
        fontSize: '12px',
        color: C.text,
      }

      /** 面板自己炸了也不白屏：把错误摊在面板中间。 */
      /* 只在 React.Component 真存在时才继承它 —— 有些加载器给的最小 react 垫片
         只有 createElement、不挂 Component，直接读 .prototype 会让整个 bundle
         在 factory 阶段就抛错，那样面板连「出错了」都显示不出来。 */
      var BaseComponent = (React && React.Component) ? React.Component : function (props) { this.props = props }
      function Boundary(props) {
        BaseComponent.call(this, props)
        this.state = { error: null }
      }
      Boundary.prototype = Object.create(BaseComponent.prototype || {})
      Boundary.prototype.constructor = Boundary
      Boundary.getDerivedStateFromError = function (error) {
        return { error: error }
      }
      Boundary.prototype.componentDidCatch = function (error, info) {
        try {
          console.error('[dsh-plugin-vitality] panel crashed', error, info)
        } catch { /* 日志失败也不该连锁 */ }
      }
      Boundary.prototype.render = function () {
        if (this.state.error === null) return this.props.children
        var t = this.props.t
        var message = String((this.state.error && this.state.error.message) || this.state.error)
        return h('div', {
          style: Object.assign({}, rootStyle, { padding: '14px 12px', gap: '6px' }),
        },
        h('div', { style: { fontSize: '12.5px', fontWeight: 600, color: C.text } }, t('crash.title')),
        h('div', { style: { fontSize: '11px', lineHeight: '16px', color: C.sub } }, t('crash.desc')),
        h('code', {
          style: {
            fontSize: '10.5px',
            lineHeight: '16px',
            color: C.danger,
            wordBreak: 'break-all',
            userSelect: 'text',
            marginTop: '4px',
          },
        }, message))
      }

      /** slot 真正挂的组件：先兜错误，再画内容。 */
      function Panel(props) {
        var t = typeof props.t === 'function' ? props.t : function (key, params) {
          var template = zh[key] === undefined ? String(key) : zh[key]
          if (params === undefined) return template
          return template.replace(/\{(\w+)\}/g, function (match, name) {
            return params[name] === undefined ? match : String(params[name])
          })
        }
        var locale = 'zh'
        return h(Boundary, { t: t }, h(Body, { t: t, locale: locale, sessionId: props.sessionId }))
      }

      /** 引导页图标：心跳线 + 一块拼图。 */
      function VitalityIcon(props) {
        var size = props && props.size ? props.size : 16
        return h('svg', {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        h('path', { d: 'M6.5 9.5h3a1.6 1.6 0 1 1 3.2 0h4.3v3.2a1.6 1.6 0 1 0 0 3.2v3.1H6.5z', opacity: 0.55 }),
        h('path', { d: 'M3 13h3l1.4-3 1.8 5.6 1.6-4 1.2 1.4h8' }))
      }

      /* ────────────── 插件页（插件市场）里的三处落点 ──────────────
       * 宿主 plugins 页通过 slots 提供三个位置：
       *   plugins.tab            → 列表 tab，ownerProps = { install, openPackage }
       *   plugins.detail.section → 详情页底部一节，ownerProps = { subject }
       *   plugins.detail.badge   → 详情页标题旁，ownerProps = { subject }
       * 只有「本地包详情」(RowDetail) 的 subject 带 pkg.name；官方条目详情
       * (ItemDetail) 的 subject 只有 { kind:'item', id }。拿不到包名时一律 return null ——
       * 不渲染空壳，也不写「未知」充数。
       */

      var PLUGIN_TAB_ID = 'vitality-plugins'

      /* 两个接口：/snapshot 是已装（stats + items），/pool 是候选池（counts/labels/chipOrder/items）。
       * 15 秒短缓存：tab、badge、section 可能同时挂载，别打三遍。 */
      var pluginDataCache = { at: 0, snap: null, pool: null, inflight: null }

      function fetchJsonOk(url) {
        return fetch(url, { headers: { accept: 'application/json' } }).then(function (res) {
          return res.json().then(function (payload) {
            if (!payload || payload.ok !== true) {
              throw new Error(payload && payload.error && payload.error.message ? payload.error.message : 'HTTP ' + res.status)
            }
            return payload.value
          })
        })
      }

      function softFetch(url) {
        return fetchJsonOk(url).catch(function (error) {
          return { status: 'error', reason: String(error && error.message ? error.message : error) }
        })
      }

      function loadPluginData(force) {
        var now = Date.now()
        if (force !== true && pluginDataCache.inflight) return pluginDataCache.inflight
        if (force !== true && pluginDataCache.at > 0 && now - pluginDataCache.at < 15000) {
          return Promise.resolve(pluginDataCache)
        }
        var job = Promise.all([softFetch(API + 'snapshot'), softFetch(API + 'pool')]).then(function (pair) {
          pluginDataCache = { at: Date.now(), snap: pair[0], pool: pair[1], inflight: null }
          return pluginDataCache
        })
        pluginDataCache.inflight = job
        return job
      }

      /** 已挂载的 tab 组件订阅者；「刷新」按钮要能立刻把新数据推给它，
       *  否则点了按钮只是重新渲染旧 state（用户会以为刷新失灵）。 */
      var pluginDataSubscribers = []

      function reloadPluginData() {
        return loadPluginData(true).then(function (next) {
          for (var i = 0; i < pluginDataSubscribers.length; i += 1) {
            try { pluginDataSubscribers[i](next) } catch (err) { /* 单个订阅者出错不影响其它 */ }
          }
          return next
        })
      }

      function usePluginData(refreshMs) {
        var pair = React.useState({ snap: null, pool: null, loading: true })
        var data = pair[0]
        var setData = pair[1]
        React.useEffect(function () {
          var alive = true
          function apply(next) {
            if (alive && next) setData({ snap: next.snap || null, pool: next.pool || null, loading: false })
          }
          pluginDataSubscribers.push(apply)
          function fail() {
            if (alive) setData({ snap: null, pool: null, loading: false })
          }
          loadPluginData(true).then(apply, fail)
          var timer = setInterval(function () { loadPluginData(true).then(apply, fail) }, refreshMs || 60000)
          return function () {
            alive = false
            clearInterval(timer)
            var at = pluginDataSubscribers.indexOf(apply)
            if (at >= 0) pluginDataSubscribers.splice(at, 1)
          }
        }, [])
        return data
      }

      /* ───────────────────── 纯函数（可单测，不带组件） ───────────────────── */

      var TIER_RANK = { high: 0, mid: 1, low: 2, dormant: 3, extinct: 4 }

      function tierRankOf(key) {
        return TIER_RANK[key] === undefined ? 9 : TIER_RANK[key]
      }

      function installedRows(snap) {
        var items = snap && Array.isArray(snap.items) ? snap.items : []
        var rows = []
        for (var i = 0; i < items.length; i += 1) {
          var item = items[i]
          if (!item || typeof item.name !== 'string' || item.name === '') continue
          rows.push(item)
        }
        rows.sort(function (a, b) {
          var diff = tierRankOf(a.tier) - tierRankOf(b.tier)
          if (diff !== 0) return diff
          return String(a.name).localeCompare(String(b.name))
        })
        return rows
      }

      /** 候选池排序：直接用池子给的 sortKey（不自己算占位强度），同分按名字。 */
      function candidateRows(pool) {
        var items = pool && Array.isArray(pool.items) ? pool.items : []
        var rows = []
        for (var i = 0; i < items.length; i += 1) {
          var item = items[i]
          if (!item || item.installed !== false) continue
          if (typeof item.name !== 'string' || item.name === '') continue
          rows.push(item)
        }
        rows.sort(function (a, b) {
          var ka = Array.isArray(a.sortKey) ? a.sortKey : []
          var kb = Array.isArray(b.sortKey) ? b.sortKey : []
          var n = Math.min(ka.length, kb.length)
          for (var j = 0; j < n; j += 1) {
            if (ka[j] === kb[j]) continue
            return ka[j] < kb[j] ? -1 : 1
          }
          return String(a.name).localeCompare(String(b.name))
        })
        return rows
      }

      /** 「用过 N 次」/「未观测到调用」——null 不许写成 0。 */
      function usageLine(item, t) {
        var n = item ? item.usageCount30d : null
        if (n === null || n === undefined) {
          var text = t('plugins.usageUnknown')
          if (item && item.usageSource === 'ui_only') text += ' · ' + t('plugins.uiOnly')
          return text
        }
        return t('plugins.used', { n: n })
      }

      function lastUsedLine(item, t, nowMs) {
        var at = item ? item.lastUsedMs : null
        if (typeof at !== 'number' || !isFinite(at)) return null
        var days = Math.floor((nowMs - at) / 86400000)
        if (days <= 0) return t('plugins.usedToday')
        return t('plugins.lastUsedDays', { n: days })
      }

      function maintenanceLine(item, t) {
        var parts = []
        if (item && typeof item.versionsPerMonthStable === 'number' && isFinite(item.versionsPerMonthStable)) {
          parts.push(t('plugins.vps', { n: item.versionsPerMonthStable }))
        }
        if (item && typeof item.daysSinceUpdate === 'number' && isFinite(item.daysSinceUpdate)) {
          parts.push(t('plugins.published', { n: Math.round(item.daysSinceUpdate) }))
        }
        return parts.length ? parts.join(' · ') : null
      }

      function installableTone(state) {
        if (state === 'yes') return TONE.ok
        if (state === 'no') return TONE.bad
        return TONE.mute
      }

      function installableText(state, t) {
        if (state === 'yes') return t('plugins.canInstall')
        if (state === 'no') return t('plugins.cannotInstall')
        return t('plugins.untested')
      }

      function installSpecOf(item) {
        var name = item && item.name ? String(item.name) : ''
        var version = item && item.version ? String(item.version) : ''
        if (name === '') return ''
        return version ? name + '@' + version : name
      }

      /** 「打开」只走宿主给的 openPackage，不自己跳转。 */
      function openPlugin(name, openPackage) {
        if (typeof openPackage !== 'function') return false
        if (typeof name !== 'string' || name === '') return false
        openPackage(name)
        return true
      }

      /** 「去安装」只在 installable === true 时可用；未测不许当成可装。 */
      function installCandidate(item, install, confirmed) {
        if (!item || item.installable !== true) return null
        if (typeof install !== 'function') return null
        var spec = installSpecOf(item)
        if (spec === '') return null
        /* 宿主 installFrom({spec, registry?, title?, version?}) 会**立刻开跑**（没有二次确认），
         * 所以按钮自己必须先走一遍确认；这里 confirmed !== true 一律不调。 */
        if (confirmed !== true) return null
        install({ spec: spec, title: item.name, version: item.version })
        return spec
      }

      function CandidateRow(props) {
        var item = props.item
        var t = props.t
        var state = item.installableState || (item.installable === true ? 'yes' : item.installable === false ? 'no' : 'unknown')
        var reason = item.unknown && item.unknown.installable && item.unknown.installable.reason
        var disabled = item.installable !== true || typeof props.install !== 'function'
        var confirmPair = React.useState(false)
        var confirming = confirmPair[0]
        var setConfirming = confirmPair[1]
        var spec = installSpecOf(item)
        return h('div', {
          style: {
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            padding: '7px 10px',
            borderRadius: '8px',
            border: '1px solid ' + C.border,
            background: C.bg1,
          },
        },
        h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('span', { style: { fontSize: '12.5px', fontWeight: 600, color: C.text } }, item.name),
            h('span', { style: { fontSize: '11px', color: C.sub } }, 'v' + (item.version || '?')),
            item.vacancy ? Badge({ text: String(item.vacancy), tone: TONE.mute }) : null,
            Badge({ text: installableText(state, t), tone: installableTone(state), title: state === 'unknown' ? t('plugins.untestedTip') : reason || undefined })),
          item.oneLiner
            ? h('div', {
              style: {
                fontSize: '11.5px', color: C.sub, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              },
              title: item.oneLiner,
            }, item.oneLiner)
            : null,
          item.witness
            ? h('div', { style: { fontSize: '10.5px', color: C.faint, fontStyle: 'italic', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }, title: item.witness }, item.witness)
            : null),
        confirming
          ? h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flex: '0 0 auto' } },
            h('span', { style: { fontSize: '11px', color: TONE.warn } }, t('plugins.confirmInstall', { spec: spec })),
            h('button', {
              type: 'button',
              style: buttonStyle(true, false),
              onClick: function () { setConfirming(false); installCandidate(item, props.install, true) },
            }, t('plugins.confirmYes')),
            h('button', {
              type: 'button',
              style: buttonStyle(false, false),
              onClick: function () { setConfirming(false) },
            }, t('plugins.confirmNo')))
          : h('button', {
            type: 'button',
            style: buttonStyle(true, disabled),
            disabled: disabled,
            title: disabled ? (reason ? t('plugins.installReason', { reason: reason }) : t('plugins.untestedTip')) : undefined,
            onClick: function () { setConfirming(true) },
          }, t('plugins.install')))
      }

      function findInstalled(snap, name) {
        var items = snap && Array.isArray(snap.items) ? snap.items : []
        if (typeof name !== 'string' || name === '') return null
        for (var i = 0; i < items.length; i += 1) {
          if (items[i] && items[i].name === name) return items[i]
        }
        return null
      }

      function subjectPackageName(props) {
        var subject = props && props.subject
        var pkg = subject && subject.pkg
        if (!pkg || typeof pkg.name !== 'string' || pkg.name === '') return null
        return pkg.name
      }

      /* ───────────────────── 组件 ───────────────────── */

      function PluginsRow(props) {
        var item = props.item
        var t = props.t
        var nowMs = props.nowMs
        var tier = item.tier || null
        var recent = lastUsedLine(item, t, nowMs)
        var update
        if (item.outdated === true && item.installedVersion && item.latestVersion) {
          update = t('plugins.updateFromTo', { a: item.installedVersion, b: item.latestVersion })
        } else if (item.latestVersion && item.installedVersion === item.latestVersion) {
          update = t('plugins.upToDate')
        } else {
          update = t('plugins.upToDate')
        }
        return h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '7px 10px',
            borderRadius: '8px',
            border: '1px solid ' + C.border,
            background: C.bg1,
          },
        },
        h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('span', { style: { fontSize: '12.5px', fontWeight: 600, color: C.text } }, item.name),
            h('span', { style: { fontSize: '11px', color: C.sub } }, 'v' + (item.installedVersion || '?')),
            tier ? Badge({ text: tierLabel(tier, 'zh'), tone: tierColor(tier) }) : null),
          h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '11px', color: C.sub } },
            h('span', null, usageLine(item, t)),
            recent ? h('span', null, recent) : null,
            h('span', { style: { color: item.outdated === true ? TONE.warn : C.faint } }, update))),
        h('button', {
          type: 'button',
          style: buttonStyle(false, false),
          onClick: function () { openPlugin(item.name, props.openPackage) },
        }, t('plugins.open')))
      }

      function pluginsTabChips(props) {
        var t = props.t
        var counts = props.counts
        var active = props.filter
        var chips = []
        var tiers = ['high', 'mid', 'low', 'dormant', 'extinct']
        chips.push({ key: 'all', label: t('plugins.all') + ' ' + pickNumber(counts.all) })
        for (var i = 0; i < tiers.length; i += 1) {
          var key = tiers[i]
          var n = pickNumber(counts[key])
          var label = tierLabel(key, 'zh') + ' ' + n
          var on = active === key
          chips.push({
            key: key,
            label: label,
            style: Object.assign({}, chipStyle(on), n === 0 ? { opacity: 0.55 } : null),
            title: n === 0 ? t('filter.emptyTier') : (key === 'extinct' ? t('filter.extinctNote') : undefined),
          })
        }
        chips.push({
          key: null,
          label: t('plugins.onlyIssues'),
          style: Object.assign({}, chipStyle(props.issuesOnly), { marginLeft: '4px' }),
        })
        return chips
      }

      function PluginsTab(props) {
        var t = typeof props.t === 'function' ? props.t : function (key, params) {
          var template = zh[key] === undefined ? String(key) : zh[key]
          if (params === undefined) return template
          return template.replace(/\{(\w+)\}/g, function (match, name) {
            return params[name] === undefined ? match : String(params[name])
          })
        }
        var data = usePluginData(60000)
        var snap = data.snap
        var pool = data.pool
        var filterPair = React.useState('all')
        var filter = filterPair[0]
        var setFilter = filterPair[1]
        var issuesPair = React.useState(false)
        var issuesOnly = issuesPair[0]
        var setIssuesOnly = issuesPair[1]
        var nowMs = Date.now()

        var rows = installedRows(snap)
        var counts = { all: rows.length }
        for (var i = 0; i < rows.length; i += 1) {
          var key = rows[i].tier || 'unknown'
          counts[key] = pickNumber(counts[key]) + 1
        }
        var shown = []
        for (var j = 0; j < rows.length; j += 1) {
          var item = rows[j]
          if (issuesOnly && !(item.health === 'failed' || item.health === 'outdated' || item.health === 'stale' || item.health === 'disabled')) continue
          if (filter !== 'all' && (item.tier || 'unknown') !== filter) continue
          shown.push(item)
        }
        var candidates = candidateRows(pool)
        var stats = (snap && snap.stats) || {}
        var chips = pluginsTabChips({ t: t, counts: counts, filter: filter, issuesOnly: issuesOnly })
        var degraded = null
        if (snap && snap.status !== 'ok') {
          degraded = h('div', {
            style: { padding: '10px 12px', borderRadius: '8px', border: '1px solid ' + C.border, background: C.bg1, display: 'flex', flexDirection: 'column', gap: '4px' },
          },
          h('div', { style: { fontSize: '12px', fontWeight: 600, color: TONE.warn } }, t('plugins.degradedTitle')),
          h('div', { style: { fontSize: '11px', color: C.sub } }, snap.reason || t('plugins.usageUnknown')),
          snap.hint ? h('div', { style: { fontSize: '11px', color: C.faint } }, snap.hint) : null,
          h('button', {
            type: 'button',
            style: buttonStyle(false, false),
            onClick: function () { reloadPluginData() },
          }, t('plugins.recheck')))
        }

        var list = []
        for (var k = 0; k < shown.length; k += 1) {
          list.push(h(PluginsRow, { key: 'i-' + shown[k].name, item: shown[k], t: t, nowMs: nowMs, openPackage: props.openPackage }))
        }
        var candList = []
        for (var m = 0; m < candidates.length; m += 1) {
          candList.push(h(CandidateRow, { key: 'c-' + candidates[m].name, item: candidates[m], t: t, install: props.install }))
        }

        return h('div', {
          style: {
            display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 14px',
            minWidth: 0, color: C.text, fontSize: '12px', maxWidth: '100%',
          },
        },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' } },
          h('span', { style: { fontSize: '14px', fontWeight: 600 } }, t('plugins.title')),
          h('span', { style: { fontSize: '11px', color: C.sub } }, t('plugins.subtitle', { n: pickNumber(stats.installed), used: pickNumber(stats.byState ? stats.byState.active : 0) })),
          h('span', { style: { flex: '1 1 auto' } }),
          h('button', {
            type: 'button',
            style: buttonStyle(false, false),
            title: t('refresh.tip'),
            onClick: function () { reloadPluginData() },
          }, t('refresh'))),

        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h(StatCard, { value: pickNumber(stats.installed), label: t('stat.installed'), tone: C.text }),
          h(StatCard, { value: pickNumber(stats.healthy), label: t('stat.healthy'), tone: TONE.ok, title: t('stat.healthyHint', { rule: stats.healthyRule || '' }) }),
          h(StatCard, { value: pickNumber(stats.outdated), label: t('stat.outdated'), tone: pickNumber(stats.outdated) > 0 ? TONE.warn : C.text }),
          h(StatCard, { value: pickNumber(stats.failed), label: t('stat.failed'), tone: pickNumber(stats.failed) > 0 ? TONE.bad : C.text })),

        degraded,

        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
          chips.map(function (chip) {
            return h('button', {
              key: 'chip-' + String(chip.key),
              type: 'button',
              title: chip.title,
              style: chip.style || chipStyle(false),
              onClick: function () {
                if (chip.key === null) setIssuesOnly(!issuesOnly)
                else { setFilter(chip.key); setIssuesOnly(false) }
              },
            }, chip.label)
          })),

        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          list.length ? list : h('div', { style: { fontSize: '11px', color: C.faint, padding: '8px 2px' } }, t('plugins.empty'))),

        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px', paddingTop: '10px', borderTop: '1px solid ' + C.border } },
          h('span', { style: { fontSize: '13px', fontWeight: 600 } }, t('plugins.candidates', { n: candidates.length })),
          h('span', { style: { fontSize: '11px', color: C.faint } }, t('plugins.candidatesHint'))),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          candList.length ? candList : h('div', { style: { fontSize: '11px', color: C.faint, padding: '8px 2px' } }, t('plugins.empty'))))
      }

      /** 详情页标题旁的档位徽章；不在体检数据里 → 不渲染。 */
      function VitalityBadge(props) {
        var t = typeof props.t === 'function' ? props.t : function (key) { return zh[key] || key }
        var name = subjectPackageName(props)
        if (name === null) return null
        var data = usePluginData(60000)
        var item = findInstalled(data.snap, name)
        if (item === null || !item.tier) return null
        return Badge({ text: tierLabel(item.tier, 'zh'), tone: tierColor(item.tier), title: t('plugins.detail.title') })
      }

      /** 详情页底部「运行与使用」；不在体检数据里 → return null（不渲染空壳）。 */
      function VitalityDetailSection(props) {
        var t = typeof props.t === 'function' ? props.t : function (key, params) {
          var template = zh[key] === undefined ? String(key) : zh[key]
          if (params === undefined) return template
          return template.replace(/\{(\w+)\}/g, function (match, key) {
            return params[key] === undefined ? match : String(params[key])
          })
        }
        var name = subjectPackageName(props)
        if (name === null) return null
        var data = usePluginData(60000)
        var item = findInstalled(data.snap, name)
        if (item === null) return null
        var nowMs = Date.now()
        var recent = lastUsedLine(item, t, nowMs)
        var maintenance = maintenanceLine(item, t)
        return h('section', {
          style: {
            display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px',
            padding: '10px 12px', borderRadius: '8px',
            border: '1px solid ' + C.border, background: C.bg1,
          },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h('span', { style: { fontSize: '12.5px', fontWeight: 600 } }, t('plugins.detail.title')),
          item.tier ? Badge({ text: tierLabel(item.tier, 'zh'), tone: tierColor(item.tier) }) : null),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px 14px' } },
          field(t('plugins.detail.tier'), item.tier ? tierLabel(item.tier, 'zh') : t('tier.none'), C.text),
          field(t('plugins.detail.usage'), usageLine(item, t), C.text),
          field(t('plugins.detail.recent'), recent || t('plugins.detail.none'), C.sub),
          field(t('plugins.detail.maintenance'), maintenance || t('plugins.detail.none'), C.sub)))
      }

      function apply(ctx) {
        ctx.effect(function () {
          /* 插件页那份文案单独放 PLUGIN_PAGE_I18N，合并进同一个命名空间：
           * 两处落点共用 NS，bind(NS) 才能在两边都取到词条。 */
          var zhAll = Object.assign({}, zh, PLUGIN_PAGE_I18N.zh)
          var enAll = Object.assign({}, en, PLUGIN_PAGE_I18N.en)
          return ctx.locale.register(NS, { zh: zhAll, en: enAll })
        }, 'dsh-plugin-vitality: dictionaries')

        ctx.effect(function () {
          return ctx.sidebarRightTabs.register({
            id: KIND,
            kind: KIND,
            title: function () { return ctx.locale.bind(NS)('tab.title') },
            guide: [{
              id: KIND,
              /**
               * 「+」菜单按 guide.order 升序排（内置 Files/Git/… 用 10/20/30/35/40，
               * 未声明的扩展默认 100）。这里排 45：紧贴内置项之后，第 7 个就在首屏，
               * 不用滚到底部找 —— 排在 2400 的深海鱼篓就是这么被挤出视口的。
               */
              order: 45,
              title: function () { return ctx.locale.bind(NS)('tab.guide') },
              description: function () { return ctx.locale.bind(NS)('tab.guideDesc') },
              icon: VitalityIcon,
            }],
          })
        }, 'dsh-plugin-vitality: tab type')

        ctx.effect(function () {
          return ctx.slots.inject('sidebar.right.pane.tab', function () {
            return ctx.slots.register({
              name: 'sidebar.right.pane.tab',
              key: KIND,
              locale: NS,
            }, Panel)
          })
        }, 'dsh-plugin-vitality: pane body')

        /* ─────────── 插件页三处落点（只加，不动右栏） ───────────
         * plugins.tab 由插件页 `renderSlot("plugins.tab", { install, openPackage }, { only: tab })`
         * 渲染：owner 只渲染当前选中的 tab，并把 install / openPackage 两个回调传进来。
         * order -2 是刻意的：已安装（内置）→ 活力(-2) → 插件市场(-1) → 发现(0)，
         * 写成 -0.5 会排到插件市场后面（lead 实测更正过一次）。 */
        ctx.effect(function () {
          return ctx.slots.inject('plugins.tab', function () {
            return ctx.slots.register({
              name: 'plugins.tab',
              id: PLUGIN_TAB_ID,
              order: -2,
              label: function () { return ctx.locale.bind(NS)('plugins.tab') },
              locale: NS,
              inject: function () { return { t: ctx.locale.bind(NS) } },
            }, PluginsTab)
          })
        }, 'dsh-plugin-vitality: plugins tab')

        /* 详情页区块：95 —— dsh-market-source 是 90、更新页脚是 1000，塞中间不撞。
         * subject 只有 { kind:"row", pkg, row } 时才有包名；{ kind:"item" } 一律返回 null。 */
        ctx.effect(function () {
          return ctx.slots.inject('plugins.detail.section', function () {
            return ctx.slots.register({
              name: 'plugins.detail.section',
              id: 'vitality-detail',
              order: 95,
              locale: NS,
              inject: function () { return { t: ctx.locale.bind(NS) } },
            }, VitalityDetailSection)
          })
        }, 'dsh-plugin-vitality: detail section')

        /* 标题旁的档位徽章：60（这个槽此前零占用）。 */
        ctx.effect(function () {
          return ctx.slots.inject('plugins.detail.badge', function () {
            return ctx.slots.register({
              name: 'plugins.detail.badge',
              id: 'vitality-badge',
              order: 60,
              locale: NS,
              inject: function () { return { t: ctx.locale.bind(NS) } },
            }, VitalityBadge)
          })
        }, 'dsh-plugin-vitality: detail badge')
      }

      exports.name = 'dsh-plugin-vitality'
      exports.inject = ['slots', 'locale', 'sidebarRightTabs']
      exports.apply = apply
      return module.exports
    },
  })
})()
