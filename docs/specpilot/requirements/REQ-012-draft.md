# REQ-012-review-match-decisions

> 状态：✅ 已完成（保留作为技术方案参考）

---

## 【执行模式】

- 先出方案

---

## 【关联需求】

- 所属阶段 [REQ-009](REQ-009-draft.md)
- 依赖 [REQ-011](REQ-011-draft.md)
- 参考 [REQ-006](REQ-006-draft.md)

---

## 【代码位置说明】

- `src/app.js`
- `src/page.html`
- `src/engine.js`（现有听牌分析）

---

## 【需求内容】

### 3.3 · 关键回合复盘

对已结束的牌局展示关键决策，包括当时看见的信息、实际选择、可选动作及能复核的说明。

---

## 【业务规则】

- 记录并按时序展示首批关键回合，优先考虑明显的出牌取舍和胡牌相关操作。
- 展示当时可知的牌与可选操作。可计算听口时给出余张上限和依据，信息不足时标明分析范围。
- 终局结果和复盘记录来自同一场对局。没有符合条件的回合时给出明确状态。

---

## 【验收标准】

可复现牌局的关键回合能跳转查看，手牌、动作、公开信息与事件记录一致，解析只使用当时可知的信息。

---

## 【上下文信息】

设计方向见[阶段技术设计](REQ-009-design.md)。

---

## 【需求确认】

用户于 2026-11-23 确认以下口径（全部采纳分析建议）。本需求复用 `Match`（REQ-010）事件快照、`MatchPlay`（REQ-011）对局会话以及 `Mahjong.evaluateWin` 与手牌分析（REQ-006），实际设计和实施以此为准。

### 术语定义

| 术语 | 定义 |
|-----|------|
| 复盘视角 | 首版固定复盘玩家（座位 `0`）在本局中的关键决策，不混入三位电脑对手的普通操作。 |
| 决策当时可见信息 | 该决策对应的 `action` 事件在执行前记录的 `snapshot = Match.viewForSeat(state, 0)`，仅含玩家当时手牌、上下翻牌、四家牌河、四家已亮副露、各家手牌张数、可摸区/海底余张数、当前待响应牌及本座合法动作。严禁使用牌墙未摸牌或终局摊开的对手暗手。 |
| 关键回合 | 玩家（座位 `0`）在本局中命中「胡牌时机」「听牌出牌取舍」或「吃／碰／杠决策」三类条件之一的行动事件，按原始事件序号 `seq` 升序排列。 |
| 当时余张上限 | 对某待摸牌按 `max(0, 4 - 当时公开已知张数)` 计算的理论可摸上限。公开已知张数仅扣除当时玩家手牌、上下翻牌、四家牌河、四家已亮副露及当前待响应牌（如适用）。 |

### 数据模型设计

- **复盘摘要对象 `review`**：
  - `seed` / `dealer` / `endType`（`hu` / `draw_game`）：与同局 `state` 与 `finalSettlement` 绑定。
  - `items`：按 `seq` 升序排列的关键回合列表；若无命中则为空数组，页面展示明确空状态。
- **单条关键回合 `reviewItem`**：
  - `index`（1 起序号）、`eventSeq`（对应 `state.events` 中的 `seq`）、`category`（`hu_window` / `tenpai_discard` / `meld_choice`）、`categoryLabel`、`summary`（简明结论标签，如「错失更高听口」「已选听口最优」「放弃胡牌」「已胡牌」「吃／碰／杠取舍」）。
  - `snapshot`：该事件保存的 `Match.viewForSeat(state, 0)` 只读副本（手牌、上下翻、四家牌河、四家副露、待响应牌、余牌数、合法动作列表）。
  - `actualAction`：玩家当时实际提交的动作（动作种类、打出牌或吃碰杠用牌）。
  - `analysis`：可复核的解析结果：
    - 出牌听口分析（`tenpai_discard` 及含出牌选项的 `hu_window`）：列出当时所有可听牌舍牌（按当时余张上限降序、牌号升序，含各自听口牌、余张与胡型），标出并列最优舍牌与玩家实际舍牌的余张差额；若实际舍牌拆掉听牌则标示「实际舍牌未听牌（0 张）」。
    - 胡牌时机分析（`hu_window`）：列明来牌来源（自摸／点炮／抢补杠胡）、候选牌型、表内胡分或「分值待核」标记，以及实际是否选择胡牌。
    - 吃／碰／杠分析（`meld_choice`）：列明当时全部可选吃法／碰／明杠／暗杠／补杠与过牌选项及实际选择，并附注信息范围说明。
    - `scopeNote`：明确标注分析边界（如「仅基于当时公开牌面的下一摸听口余张上限，不含对手放铳风险与做牌收益」）。
  - `canOpenInHandAnalysis`：布尔值，仅当该回合为门清（`snapshot.melds[0].length === 0`）且手牌恰为 14 张的出牌回合时为 `true`。

### 业务规则

| 条件 | 处理 |
|-----|------|
| 复盘视角范围 | 首版只从 `state.events` 中筛选 `type === "action" && seat === 0` 的玩家决策，忽略电脑行动与系统事件。 |
| 关键回合 · 胡牌时机 | 玩家 `snapshot.legalActions` 包含 `type === "hu"` 时（自摸、点炮胡或抢补杠胡），无论实际选胡、过还是改打出牌，均纳入关键回合。 |
| 关键回合 · 听牌出牌取舍 | 玩家处于 `turn` 阶段执行 `discard` 且当时存在至少一种下一摸可听牌的合法舍牌（支持门清与带副露手牌）时纳入关键回合；展示最优舍牌与实际舍牌的听口及余张对比，区分「错失更高听口／拆听」与「已选听口最优」。 |
| 关键回合 · 吃／碰／杠决策 | 玩家面对 `chi`、`pong`、`ming_kong` 响应窗口（无论执行或过牌），或在 `turn` 阶段拥有 `an_kong` / `bu_kong` 合法动作时纳入关键回合。 |
| 空状态处理 | 若整局结束后玩家未命中任何上述三类关键回合，明确展示「本局未出现符合条件的关键决策回合」，不强行拼凑普通未听牌摸打。 |
| 严格使用当时可见信息 | 听口枚举复用 `Mahjong.evaluateWin(hand, melds, upperJing.primary)`，余张上限仅扣除 `snapshot` 内公开牌与本座手牌；绝不读取牌墙剩余牌或终局才摊开的对手暗手。 |
| 信息不足说明 | 对吃／碰／杠决策及无法仅靠下一摸听口下定论的局面，展示固定口径说明，标明分析仅覆盖当时公开信息下的下一摸听口余张上限，不评估放铳风险与做牌路线。 |
| 页面展示与跳转 | 嵌入「人机陪练」终局结算面板（`#match-settlement`）下方，与同局结算并存；提供按时序排列的关键回合列表、点击跳转到任意回合及「上一回合／下一回合」切换，展示当时手牌、待响应牌、上下精、四家牌河与副露摘要、可选动作、实际选择及复核解析。 |
| 衔接手牌分析 | 当关键回合满足门清 14 张出牌时，提供「带入手牌分析」按钮（复用 REQ-006，复制当时 14 张手牌与上正精并切至手牌分析页独立编辑）；带副露或非 14 张回合自动隐藏该按钮。 |
| 内存态与生命周期 | 沿用 REQ-011 单页内存态：切到其他页签或规则弹窗再返回「人机陪练」时保留当前局结算与复盘选中进度；点击「再来一局／重新开局」时清空上一局复盘；首版不做跨刷新持久化。 |

### 数据流/调用链路

1. **终局触发**：牌局进入 `state.phase === "ended"` → `matchSession` 一次性生成终局结算 `MatchPlay.settleMatch(state, scoringData)`，同时基于同一 `state` 调用复盘构建函数（如 `MatchReview.buildReview(state)`）生成只读 `review` 对象并缓存在 `matchSession.review`。
2. **事件提取与分析**：遍历 `state.events`，过滤 `type === "action" && seat === 0` 且带 `snapshot` 的事件 → 仅用 `event.snapshot` 计算公开已知牌计数、调用 `Mahjong.evaluateWin` 枚举带副露/门清舍牌听口与余张上限 → 按三类规则筛选并生成 `review.items`。
3. **交互与跳转**：在 `#match-settlement` 下方渲染关键回合列表与当前选中回合详情；用户点击列表项或「上一回合／下一回合」切换 `matchSession.reviewIndex` 并重绘详情区；若点击「带入手牌分析」，将当时 14 张手牌与 `snapshot.upperJing.primary` 传入既有手牌分析页入口并切换视图。

### 边界条件

- **同一事件同时命中多类**：例如玩家自摸可胡时同时可暗杠或有听牌舍牌，合并为单条关键回合（主类别归 `hu_window`），避免同一 `seq` 重复出现两条卡片，并在详情中同时展示胡牌信息与舍牌/杠牌选项。
- **带副露手牌的舍牌分析**：当 `snapshot.melds[0].length > 0` 时，暗手张数为 `14 - melds.length * 3`（如 11 / 8 / 5 / 2 张），听口计算须带入 `snapshot.melds[0]` 并禁止展示门清限定的「带入手牌分析」按钮。
- **牌局未结束不展示复盘**：仅在 `state.phase === "ended"` 后构建并展示复盘区域，防止局中泄露或打断操作。
- **终局一致性**：复盘中的每一条手牌、公开牌河、副露、可选动作和实际动作均直接溯源至同一 `state.events[i]`，可复现牌局重复生成完全一致的复盘结果。
- **零回归**：不修改 `src/engine.js` 既有判胡/听口口径，也不破坏 `src/practice-solutions.json` 哈希与既有 31 项测试。

### 涉及代码文件

| 文件 | 修改内容 |
|-----|---------|
| `src/match-review.js`（新增，或并入 `src/match-play.js`，具体划分在技术方案确定） | 基于 `state.events` 与 `snapshot` 实现纯逻辑关键回合筛选、带副露/门清公开余张听口复核与信息范围说明生成 |
| `src/page.html` | 在 `#match-settlement` 内新增「关键回合复盘」区块（回合列表、上一/下一切换、局面与解析详情容器） |
| `src/app.js` | 在终局时构建并缓存 `matchSession.review`，绑定回合跳转、详情渲染及门清 14 张「带入手牌分析」联动 |
| `src/style.css` | 新增复盘回合列表、选中态、手牌/牌河快照及对比解析的移动端与桌面端样式 |
| `scripts/build.py` | 如新增独立脚本文件则合入 `dist/index.html` 单文件构建 |
| `tests/match-review.test.cjs`（新增） | 用可复现牌局验证胡牌时机、听牌取舍（门清与带副露）、吃碰杠决策、空状态、禁止使用未来/暗牌信息及事件一致性 |

---

## 【技术方案】

已于 2026-11-24 确认并开始实施。

### 改动范围

- 新增 `src/match-review.js`：纯逻辑复盘模块（全局对象 `MatchReview`，零 DOM 依赖），从已结束牌局的 `state.events` 中筛选玩家（座位 0）关键回合，仅基于决策前 `snapshot` 计算门清与带副露手牌的听口、余张上限与复核说明。
- 修改 `scripts/build.py`：将 `src/match-review.js` 纳入 `dist/index.html` 单文件构建（位于 `match-play.js` 之后、`app.js` 之前）。
- 修改 `src/page.html`、`src/app.js`、`src/style.css`：在「人机陪练」终局结算面板（`#match-settlement`）下方新增「关键回合复盘」区块，支持按时序列表跳转、「上一回合／下一回合」切换、展示当时手牌／待响应牌／四家公开牌河与副露／可选动作对比／复核说明，并为门清 14 张出牌回合提供「带入手牌分析」联动。
- 新增 `tests/match-review.test.cjs`：覆盖胡牌时机、门清与带副露听牌取舍、吃碰杠决策、空状态、同事件多类去重、严禁使用未来/暗牌信息及事件一致性。
- 不修改 `src/engine.js`、`src/scoring.js` 与 `src/match.js`，确保 `src/practice-solutions.json` 哈希与既有测试零回归。

### 核心接口

| 接口 | 职责 |
| --- | --- |
| `MatchReview.visibleCountsFromSnapshot(snapshot)` | 仅统计 `snapshot` 中的本座手牌、上下翻牌、四家牌河、四家已亮副露与待响应牌，不读取牌墙或他家暗手。 |
| `MatchReview.analyzeSnapshotDiscards(snapshot)` | 复用 `Mahjong.evaluateWin(restHand, melds, upperJing.primary)`，对门清（14 张）或带副露（`14 - melds.length * 3` 张）手牌枚举全部合法舍牌的下一摸听口、牌型与当时余张上限，按余张降序、牌号升序排序。 |
| `MatchReview.buildReview(state)` | 仅在 `state.phase === "ended"` 时扫描 `state.events` 中 `type === "action" && seat === 0` 的事件，按优先级归类（`hu_window` > `tenpai_discard` > `meld_choice`，同一 `seq` 合并去重），返回 `{ ok, seed, dealer, endType, items }`。 |

### 页面交互与状态

- 终局时 `matchSession` 一次性生成 `finalSettlement` 与 `review = MatchReview.buildReview(state)`，默认选中 `reviewIndex = 0`；无关键回合时显示明确空状态「本局未出现符合条件的关键决策回合」。
- 门清 14 张出牌回合提供「带入手牌分析」按钮，通过 `initHandAnalysis` 暴露的入口复制当时 14 张手牌与上正精并切至手牌分析页独立编辑。
- 切签返回保留 `matchSession.review` 与 `reviewIndex`，「再来一局／重新开局」时清空。

---

## 【技术方案审查记录】

- 2026-11-24：通过单元测试核对 `src/match.js` 的 `state.events` 写入格式，发现 `discard`、`bu_kong_declare`、`pong`、`ming_kong`、`chi`、`hu`、`pass` 的 `event.action.tile` 为带 `id` 的牌对象 `{ id, tile }`，而 `an_kong` 为数字牌号，且补杠记录为 `bu_kong_declare`、吃牌仅存 `useTiles`。已在 `src/match-review.js` 与 `src/app.js` 中统一标准化牌号解析、补杠动作名与吃牌顺子还原，全部 38 项测试通过。
- 2026-11-24：按 `/specpilot:check REQ-012` 自审结果补齐 `.match-review-discards summary` / `.analysis-discard-head` / `.analysis-discard-meta` 排版样式、`MatchReview.buildReview(state, { seed })` 种子透传以及草稿顶部状态同步。

---

## 【实施提交记录】

- 工作区已完成代码、构建产物 `dist/index.html` 与单元测试 `tests/match-review.test.cjs`（待复核与提交）。

---

## 【经验总结】

- `Match.applyAction` 写入 `state.events` 的 `action` 结构与 `legalActions` 存在细微差异（如牌对象 vs 牌号、`bu_kong_declare` vs `bu_kong`、`chi` 仅存 `useTiles`），消费事件流的复盘逻辑须统一通过归一化函数取值。
- 复盘只读消费 `event.snapshot`（含本座手牌、上下翻牌、四家牌河、四家副露与待响应牌），在测试中显式篡改 `state.liveWall` 与他家暗手可可靠回归验证信息隔离。
