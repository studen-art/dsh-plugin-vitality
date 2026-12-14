# Changelog

## 0.2.1 · 2026-12-14

### Changed

- Public distribution metadata now points at the `studen-art/dsh-plugin-vitality` repository.
- No runtime logic changes from 0.2.0; the panel, bundle, and client code are unchanged.

## 0.2.0 · 2026-11-17

### Added

- 面板头部在数据过期时自报：`generatedAt` 距今 ≥ 3 天，副标题最前面显示「数据已 N 天未更新」并使用 warn 色。
- 补齐 LICENSE（MIT）。
- README 增加安装/卸载命令与更新记录。

### Fixed

- **`ageText` 死代码**：头部算了「N 天前」，但从来没被渲染。现在进入副标题（`数据 <时刻> · <N 天前> · …`）。
- **客户端 bundle 在最小 react 垫片下抛错**：`Object.create(React.Component.prototype)` 在只提供 `createElement` 的加载器里直接抛 `Cannot read properties of undefined (reading 'prototype')`，整个 factory 失败、面板连错误信息都显示不出来。改为 `BaseComponent = React.Component || function () {}` 后再继承。
- **重复加载**：同一 bundle 被送到页面两次时（自己的 patch + 别的侧栏插件 inject `dsh-client-modules`），加载器按 id 去重会在第二次注册抛错，打断整个 web 启动。加 `window.__dshVitalityLoaded` 幂等护栏。

### Changed（配套数据侧，不在本仓库）

- 体检脚本 `expectedCards` 基线从写死的 34 改成按 `items.length` 自校准。
- `npm` 阶段对已装包强制刷新 dist-tags（此前 checkpoint 缓存导致「待更新」恒为 0）。
- loader 抓取去掉写死的 274，改为与 `plugin_manager list_plugins` 的 `total` 对账。
- `groups` 增加「未分类」桶，保证 `sum(groups.count) === items.length`。

## 0.1.0

首个版本：右栏面板、`插件体检.json` 契约（v1 `installed[]` / v2 `items[]`）、五档分层、收录池、分类映射。
