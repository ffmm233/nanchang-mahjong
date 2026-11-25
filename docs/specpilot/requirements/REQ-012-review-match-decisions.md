# REQ-012-review-match-decisions

> 3.3 · 关键回合复盘：基于同局事件快照对已结束牌局的玩家关键决策进行按时序回看、公开余张听口复核与门清手牌分析联动。

---

## 基本信息

| 字段 | 值 |
|------|-----|
| **编号** | REQ-012 |
| **状态** | completed |
| **创建时间** | 2026-11-11 |
| **完成时间** | 2026-11-24 |
| **关联需求** | 所属阶段 [REQ-009](REQ-009-draft.md)、依赖 [REQ-011](REQ-011-play-against-computers.md)、参考 [REQ-006](REQ-006-analyze-custom-hands.md) |
| **业务模块** | 人机陪练 |

---

## 需求描述

### 原始需求

```
对已结束的牌局展示关键决策，包括当时看见的信息、实际选择、可选动作及能复核的说明。
记录并按时序展示首批关键回合，优先考虑明显的出牌取舍和胡牌相关操作；展示当时可知的牌与可选操作，可计算听口时给出余张上限和依据，信息不足时标明分析范围；终局结果和复盘记录来自同一场对局，没有符合条件的回合时给出明确状态。
```

### 需求确认

#### 术语定义
- **复盘视角**：首版固定复盘玩家（座位 `0`）在本局中的关键决策，不混入三位电脑对手的普通操作。
- **决策当时可见信息**：对应 `action` 事件执行前记录的 `snapshot = Match.viewForSeat(state, 0)`，仅含本座手牌、上下翻牌、四家牌河、四家已亮副露、各家手牌张数、可摸区/海底余张数、当前待响应牌及本座合法动作，严禁读取牌墙未摸牌或他家终局暗手。
- **关键回合**：玩家命中「胡牌时机」「听牌出牌取舍」或「吃／碰／杠决策」三类条件之一的行动事件，按原始事件序号 `seq` 升序排列。
- **当时余张上限**：按 `max(0, 4 - 当时公开已知张数)` 计算的理论可摸上限，公开已知张数仅扣除 `snapshot` 内的本座手牌、上下翻牌、四家牌河、四家已亮副露与待响应牌。

#### 业务规则
- 首版仅筛选 `state.events` 中 `type === "action" && seat === 0` 的玩家决策，按 `hu_window` > `tenpai_discard` > `meld_choice` 归类，同一 `seq` 合并去重。
- 复用 `Mahjong.evaluateWin` 支持门清 14 张与带副露手牌的下一摸听口枚举与余张对比，标示「已选听口最优」「错失更多听口」「拆听／未听牌」并附带固定口径分析范围说明。
- 整局无命中回合时展示明确空状态「本局未出现符合条件的关键决策回合。」。
- 嵌入「人机陪练」终局结算面板（`#match-settlement`）下方，提供回合列表跳转与「上一回合／下一回合」切换；门清 14 张出牌回合提供「带入手牌分析」按钮联动 REQ-006；切签保留内存态、重开清空。

#### 边界条件
- 牌局未结束时拒绝生成复盘（`ok: false`），页面隐藏复盘区块。
- 带副露手牌按 `14 - melds.length * 3` 校验暗手张数并隐藏门清限定的「带入手牌分析」按钮。
- 同一事件同时命中自摸可胡与听牌舍牌/暗杠时仅生成一条 `hu_window` 记录，详情中并列展示胡牌与舍牌分析。
- 不修改 `src/engine.js`、`src/scoring.js` 与 `src/match.js`，保证既有 31 项测试与题库哈希零回归。

### 需求理解

- **核心目标**：为单机人机陪练闭环补齐终局复盘能力，让玩家基于决策当时可见信息复核关键取舍。
- **主要改动**：新增 `src/match-review.js` 纯逻辑复盘模块，接入 `scripts/build.py` 单文件构建，在 `src/page.html`、`src/app.js`、`src/style.css` 落地复盘交互与手牌分析联动，并新增 `tests/match-review.test.cjs` 覆盖核心场景与信息隔离。
- **影响范围**：仅新增复盘模块并扩展人机陪练终局面板与手牌分析复用入口，不改动既有判胡、计分与牌局状态机逻辑。

---

## 技术方案

### 改动范围

| 文件 | 改动类型 | 说明 |
|------|----------|------|
| `src/match-review.js` | 新增 | 实现公开牌计数、门清/带副露听口枚举、三类关键回合筛选与复核摘要生成 |
| `scripts/build.py` | 修改 | 将 `src/match-review.js` 合入 `dist/index.html` 单文件产物 |
| `src/page.html` | 修改 | 在 `#match-settlement` 下方新增 `#match-review` 关键回合复盘区块 |
| `src/app.js` | 修改 | 终局构建 `matchSession.review`、渲染回合跳转与详情，暴露 `handAnalysis.openHand` 供门清 14 张回合带入 |
| `src/style.css` | 修改 | 新增复盘列表、详情卡片、听口对比汇总行及移动端响应式样式 |
| `tests/match-review.test.cjs` | 新增 | 新增 7 项测试覆盖未终局拦截、门清/带副露听口、同事件去重、点炮待响应牌、空状态、信息隔离与产物校验 |
| `dist/index.html` | 重新生成 | 包含最新 `MatchReview` 逻辑与复盘界面的单文件页面 |

### 实现思路

- `MatchReview.visibleCountsFromSnapshot(snapshot)` 严格仅从 `snapshot` 汇总本座手牌、上下翻牌、四家牌河、四家已亮副露与待响应牌。
- `MatchReview.analyzeSnapshotDiscards(snapshot)` 对门清或带副露手牌枚举合法舍牌，对 `copies > 0` 的待摸牌调用 `Mahjong.evaluateWin` 计算听口与当时余张上限并按余张降序、牌号升序排列。
- `MatchReview.buildReview(state, { seed })` 扫描 `state.events` 中玩家动作事件，统一归一化 `event.action` 的牌对象、补杠类型（`bu_kong_declare`）与吃牌用牌字段，输出只读深拷贝的复盘列表。

### 数据流

1. 牌局进入 `state.phase === "ended"` → `ensureMatchEndedArtifacts(state)` 一次性生成 `finalSettlement` 与 `review = MatchReview.buildReview(state, { seed: matchSession.seed })`。
2. `renderMatchSettlement` 调用 `renderMatchReview(matchSession.review)` 渲染回合列表、选中回合详情与四家当时公开牌面。
3. 点击列表项或「上一回合／下一回合」更新 `matchSession.reviewIndex` 重绘详情；门清 14 张回合点击「带入手牌分析」调用 `handAnalysis.openHand(...)` 切入分析页。

---

## 关键代码

- 公开牌计数与门清/带副露听口枚举：`src/match-review.js`（`visibleCountsFromSnapshot`、`analyzeSnapshotDiscards`）
- 关键回合筛选与去重：`src/match-review.js`（`buildReview`）
- 终局复盘渲染与手牌分析联动：`src/app.js`（`ensureMatchEndedArtifacts`、`renderMatchReview`、`initHandAnalysis().openHand`）

---

## 业务规则

| 规则编号 | 规则描述 |
|----------|----------|
| R1 | 仅筛选玩家（座位 0）在已结束牌局中的胡牌时机、听牌出牌取舍与吃／碰／杠决策，按 `seq` 升序排列且同一 `seq` 去重。 |
| R2 | 听口与余张上限仅扣除决策前 `snapshot` 中的本座手牌与桌面公开牌，严禁读取牌墙未摸牌与终局他家暗手。 |
| R3 | 无关键回合时展示明确空状态；每条复盘结论均附带固定口径分析范围说明。 |
| R4 | 仅门清 14 张出牌回合提供「带入手牌分析」入口，带副露或非 14 张回合自动隐藏。 |

---

## 上下文信息

### 相关代码位置

| 功能 | 文件 | 方法/结构体 |
|------|------|-------------|
| 复盘纯逻辑 | `src/match-review.js` | `MatchReview.visibleCountsFromSnapshot` / `analyzeSnapshotDiscards` / `buildReview` |
| 复盘交互渲染 | `src/app.js` | `ensureMatchEndedArtifacts` / `renderMatchReview` / `renderReviewDiscardSection` / `formatReviewAction` |
| 手牌分析带入 | `src/app.js` | `initHandAnalysis().openHand` |
| 单文件构建 | `scripts/build.py` | 脚本拼装列表 |
| 自动化测试 | `tests/match-review.test.cjs` | 7 项复盘单元测试（全量 38 项通过） |

---

## 备注

- **踩坑点**：`Match.applyAction` 写入 `state.events` 的 `action` 结构与 `legalActions` 存在差异（如 `discard`/`chi`/`pong`/`hu`/`pass` 的 `tile` 为 `{ id, tile }` 对象、补杠存为 `bu_kong_declare`、吃牌仅存 `useTiles`），已在复盘逻辑与界面格式化中统一归一化；自审阶段同时补齐了复盘听口对比行 CSS 类与 `review.seed` 字段透传。
- **注意事项**：本次通过 38 项自动化测试与单文件产物构建验收，尚未在真实浏览器中手动点击核对视觉排版；吃／碰／杠回合按首版边界仅列明可选动作与分析范围说明，不模拟吃碰后的后续听口。

---

## 变更历史

| 时间 | 变更内容 |
|------|----------|
| 2026-11-11 | 需求创建 |
| 2026-11-23 | 需求确认 |
| 2026-11-24 | 完成技术方案、代码实现、两轮自审修正、38 项测试验证并归档 |
