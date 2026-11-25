# REQ-013-enhance-match-review

> 关键回合复盘增强：在 REQ-012 基础复盘之上引入「纯理论 vs 结合场况」双视角对照、吃／碰与过牌同维度模拟、一向听与多向听留搭筛选、听口自摸分值与偏高分路线、局中防剧透关键回合提醒及移动端终局分段切换。

---

## 基本信息

| 字段 | 值 |
|------|-----|
| **编号** | REQ-013 |
| **状态** | completed |
| **创建时间** | 2026-11-24 |
| **完成时间** | 2026-11-25 |
| **关联需求** | 迭代自 [REQ-012](REQ-012-review-match-decisions.md)、参考 [REQ-003](REQ-003-implement-round-scoring.md)、参考 [REQ-006](REQ-006-analyze-custom-hands.md) |
| **业务模块** | 人机陪练 |

---

## 需求描述

### 原始需求

```
围绕「吃」「碰」「听牌取舍」「留搭」等关键操作，同时给出「纯理论应该怎么打」与「结合场上已打出的公开牌怎么打」两套分析，锻炼静态牌理与读河变通两种能力；并在轮到玩家行动且命中关键回合时给出防剧透的实时提醒，补充南昌麻将牌型分值参考与手机端终局复盘入口优化。
```

### 需求确认

#### 术语定义
- **纯理论牌效视角**：仅扣除本座当前手牌、本座已亮副露与上下翻牌，忽略四家牌河弃牌与对手副露，给出静态牌理最优方案。
- **结合场况公开牌视角**：在纯理论基础上额外扣除四家牌河、对手已亮副露与当前待响应牌，严格不读取未摸牌墙与对手暗手。
- **场况改判（`diverged`）**：纯理论最优集合与结合场况最优集合无交集（或理论有听口而场况全部绝张）时触发的分歧标记。
- **偏高分路线（`highScoreRoute`）**：实际舍牌的场况余张少于最优，但保留了更高自摸表内胡分的听牌路线。
- **局中关键回合提醒**：轮到座位 0 行动时，仅基于当前 `Match.viewForSeat(state, 0)` 显示单行防剧透徽章（可开关，默认开启）。

#### 业务规则
- 听牌出牌、一向听留搭、多向听（向听数 ≥ 2）留搭与吃／碰选择均同步输出「纯理论」与「结合场况」双视角对照，分歧时标示「场况改判」。
- 吃／碰响应窗口模拟「吃／碰 + 打出最优 1 张」后的 13 张态，并与「过牌维持原 13 张态」在双视角下同维度对比；明杠／暗杠／补杠保留选项列举与范围说明。
- 一向听与多向听留搭分别按优先级（场况改判 → 退向 → 进张差额 ≥ 4 张）每局最多各保留 3 条，与胡牌时机、听牌取舍、吃碰选择按 `eventSeq` 升序混排。
- 听口枚举复用 `RoundScoring.settle` 计算自摸参考胡分（表外项标「分值待核」），并在满足条件时标示「偏高分路线」。
- 局中提醒仅在胡牌时机、听牌取舍、吃／碰／杠选择、高分歧一向听（场况改判、保一向听打法 ≤ 2 种，或同向听最优与次优差 ≥ 4 张）或高分歧多向听（场况改判、唯一 1 种保向听打法，或两向听且最优打法 ≤ 2 种且与次优差 ≥ 6 张）时触发，默认不剧透具体牌。

#### 边界条件
- 严格信息隔离：局中提醒与终局复盘只接收 `view` / `snapshot`，篡改牌墙与他家暗手不影响任何输出。
- 吃／碰模拟防重复计数：纯理论视角模拟吃碰时将 `pending.tile` 计入本座副露 +1；结合场况视角因 `visibleCountsFromSnapshot` 已计入 `pending.tile`，不重复叠加。
- 门清与带副露一致支持；不修改 `src/engine.js`、`src/scoring.js`、`src/match.js` 与 `src/practice-solutions.json`。

### 需求理解

- **核心目标**：将单视角终局复盘升级为「纯理论 vs 结合场况」双视角训练工具，并补齐局中防剧透提醒与移动端直达入口。
- **主要改动**：在 `src/match-review.js` 新增双视角分析、吃碰模拟、向听计算（支持南昌风／箭字牌顺子、精牌通配、小七对与十三烂）、分值参考与局中提醒；在 `src/page.html`、`src/app.js`、`src/style.css` 落地开关、徽章、终局分段 Tab 与双栏复盘卡片。
- **影响范围**：仅扩展复盘与陪练展示层，不改动牌局状态机、判胡与计分核心模块。

---

## 技术方案

### 改动范围

| 文件 | 改动类型 | 说明 |
|------|----------|------|
| `src/match-review.js` | 修改 | 新增纯理论计数、`computeShanten`、听牌/一向听/多向听双视角分析、吃碰模拟、自摸分值参考与 `inspectLiveTurn` 局中提醒 |
| `src/page.html` | 修改 | 陪练顶部新增「局中关键提醒」开关与操作区提醒徽章；`#match-settlement` 顶部新增「单局结算 / 关键复盘」分段切换 |
| `src/app.js` | 修改 | 接入局中提醒 `(token, windowId)` 缓存与渲染、终局分段切换、双视角并排卡片、吃碰对照表与分值标签 |
| `src/style.css` | 修改 | 新增局中提醒徽章、终局分段切换栏、双视角对照卡片及「场况改判 / 偏高分路线」样式 |
| `tests/match-review.test.cjs` | 修改 | 新增双视角改判、吃碰模拟、分值参考、一向听与多向听 Top-3 上限及收紧后局中提醒边界用例（全量 44 项测试通过） |
| `dist/index.html` | 重新生成 | 通过 `python3 scripts/build.py` 合入最新代码与样式 |

### 实现思路

- 一向听枚举使用数学等价的精牌万能剪枝（`evaluateWin([...sub12, jing, jing])` 与 `evaluateWin([...sub12, drawTile, jing])`）配合双视角共享 `sub12Cache`，将单回合分析耗时压到毫秒级。
- 多向听使用 `computeShanten`（覆盖南昌风／箭字牌顺子、精牌通配、小七对与十三烂）配合 `shantenCache` 计算双视角推进进张，并在 `inspectLiveTurn` 中对一向听分支做早停短路，避免冗余落入多向听计算。
- 局中提醒通过收紧一向听与多向听触发条件（基于 `activeDiscards` 与次优差额及窄路线判定），将 10 局实测触发率控制在 49.2%（平均单回合 26.7 ms）。

### 数据流

1. **局中提醒**：`renderMatch()` 轮到座位 0 且开关开启 → 按 `(matchSession.token, view.windowId)` 查缓存 → 未命中则调用 `MatchReview.inspectLiveTurn(view, { scoringTable })` → 渲染单行防剧透徽章。
2. **终局复盘**：牌局结束 → `ensureMatchEndedArtifacts(state)` 调用 `MatchReview.buildReview(state, { seed, scoringTable })` → 生成双视角听牌/留搭/吃碰复盘列表与分值参考 → 在 `#match-settlement` 顶部通过分段 Tab 一键切换查看。

---

## 关键代码

- 纯理论/场况计数与双视角分歧检测：`src/match-review.js`（`theoryCountsFromSnapshot`、`visibleCountsFromSnapshot`、`detectDivergence`）
- 一向听剪枝与多向听向听计算：`src/match-review.js`（`analyzeIshantenDual`、`computeShanten`、`analyzeMultiShantenDual`）
- 吃碰双视角模拟与局中提醒：`src/match-review.js`（`simulateMeldChoices`、`inspectLiveTurn`）
- 终局双栏卡片与局中徽章渲染：`src/app.js`（`renderMatchLiveHint`、`renderDualAnalysisSection`、`renderMeldSimulationSection`）

---

## 业务规则

| 规则编号 | 规则描述 |
|----------|----------|
| R1 | 听牌出牌、一向听留搭、多向听留搭与吃／碰选择均提供纯理论与结合场况双视角对照，分歧时标示「场况改判」。 |
| R2 | 局中提醒与终局复盘严格仅使用 `view` / `snapshot` 公开信息，不读取牌墙与对手暗手。 |
| R3 | 一向听与多向听留搭每局各最多保留 3 条高价值回合，按优先级截断后与主类回合按 `seq` 升序混排。 |
| R4 | 局中关键回合提醒默认开启且可关闭，仅提示回合性质与看河信号，不剧透具体打法。 |

---

## 上下文信息

### 相关代码位置

| 功能 | 文件 | 方法/结构体 |
|------|------|-------------|
| 双视角与向听纯逻辑 | `src/match-review.js` | `MatchReview.analyzeSnapshotDual` / `analyzeIshantenDual` / `analyzeMultiShantenDual` / `computeShanten` / `simulateMeldChoices` / `inspectLiveTurn` / `buildReview` |
| 提醒与双栏 UI 渲染 | `src/app.js` | `renderMatchLiveHint` / `renderDualAnalysisSection` / `renderMeldSimulationSection` / `renderMatchReview` |
| 自动化测试 | `tests/match-review.test.cjs` | 13 项复盘单测（全量 44 项测试通过） |

---

## 备注

- **踩坑点**：初版一向听 4 层嵌套枚举耗时过长，改为精牌万能剪枝与 `sub12Cache` 共享缓存后降至毫秒级；多向听上线初版局中提醒触发率达 87.3% 且漏报唯一保向听路线，收紧 `inspectLiveTurn` 阈值并补齐唯一保向听条件后触发率降至 49.2%；纯理论吃碰模拟需对 `pending.tile` 补记 +1 而场况版不可重复叠加。
- **注意事项**：本次通过 44 项自动化测试、10 局随机种子统计与 `dist/index.html` 单文件构建验证，未在本地浏览器中手工点测页面视觉排版。

---

## 变更历史

| 时间 | 变更内容 |
|------|----------|
| 2026-11-24 | 需求创建、确认并完成初版双视角复盘、吃碰模拟、一向听优化与局中提醒 |
| 2026-11-25 | 扩展多向听向听计算与留搭复盘、收紧局中提醒阈值、补齐单测至 44 项并归档 |
