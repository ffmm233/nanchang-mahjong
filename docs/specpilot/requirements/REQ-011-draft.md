# REQ-011-play-against-computers

> 状态：✅ 已完成（保留作为技术方案参考）

---

## 【执行模式】

- 先出方案

---

## 【关联需求】

- 所属阶段 [REQ-009](REQ-009-draft.md)
- 依赖 [REQ-010](REQ-010-draft.md)
- 依赖 [REQ-003](REQ-003-draft.md)

---

## 【代码位置说明】

- `src/engine.js`
- `src/app.js`
- `src/page.html`

---

## 【需求内容】

### 3.2 · 电脑对手与单局结算

实现三位电脑对手和可操作的单人牌局界面，使用户能从发牌打到胡牌或臭庄并查看结算。

---

## 【业务规则】

- 电脑根据自己的手牌及公开信息，在当前合法动作中选择，无法响应时自动过牌。
- 页面在用户可以行动时提供相应操作，显示牌河、已公开副露、座位和轮到谁。
- 终局使用规则确认后的所需事实调用同一结算能力，逐项展示每家分数和收付。

---

## 【验收标准】

至少用一局胡牌及一局臭庄验证从开局到结束的流程。电脑无非法操作，结算明细与对应手算样例一致。

---

## 【上下文信息】

设计方向见[阶段技术设计](REQ-009-design.md)。

---

## 【需求确认】

用户于 2026-11-23 确认以下口径（全部采纳分析建议）。本需求复用 `Match`（REQ-010）状态机与 `RoundScoring.settle`（REQ-003）结算能力，实际设计和实施以此为准。

### 术语定义

| 术语 | 定义 |
|-----|------|
| 玩家视角与座位 | 玩家固定坐在下方座位 `0`（标注「你」），按逆时针依次为下家（右，座位 `1`）、对家（上，座位 `2`）、上家（左，座位 `3`）。 |
| 公开可见信息 | `Match.viewForSeat(state, seat)` 暴露的本座手牌、上下翻牌、四家牌河、四家已亮副露、各家手牌张数、可摸区/海底余张数、当前待响应牌及本座合法动作。电脑对手严禁读取牌墙或他家暗牌。 |
| 终局上精 | 牌局结束时，各家在「手牌 + 全部亮出副露（吃/碰/明杠/补杠/暗杠）」中持有的上正精（2 分/张）与上副精（1 分/张）加权精分；胡牌者手牌包含胡进张，已打入牌河的精牌不计入。 |
| 分值待核项 | 当前计分表尚未录入或规则第 6.5 节待确认的胡牌计分项（如抢补杠胡、表外组合牌型），终局结算时明确标注「分值待核」与原因，不阻塞已确认项目的结算展示。 |

### 数据模型设计

- **开局配置**：支持指定庄家（默认支持「你坐庄」或「随机定庄」）与自动洗牌掷骰；底层支持传入固定牌墙、骰点或随机种子，便于可复现验收与后续 REQ-012 复盘。
- **电脑决策输入/输出**：输入仅为 `Match.viewForSeat(state, seat)`；输出为 `view.legalActions` 中的一项合法动作（附带当前 `windowId`），无合法响应时由调度层自动跳过或交由 `pass` 推进。
- **单局结算模型（桥接 `Match` 与 `RoundScoring.settle`）**：
  - **开局下精 `openingJing`**：取 `state.opening` 中的四家起手牌、`lowerJing`（`primary`/`secondary`）与 `upperFlip`。
  - **局中抄庄 `copyDealer`**：取 `state.endResult.facts.copyDealer`。
  - **终局上精 `closingJing`**：按 `state.endResult.hands[seat]` 与 `state.endResult.melds[seat]` 汇总四家上正精（×2）与上副精（×1）得分。
  - **终局胡牌 `win`**：仅胡牌终局存在；结合 `state.endResult`（`winner`、`method`、`source`、`baseTypes`、`facts`）映射计分表内合法项（含 `德中德*` 与闲家首摸精吊地胡），按表内最高分项入选；若落入抢补杠胡或表外组合则标记 `winPending`（「分值待核」）。
  - **结算结果对象**：包含四家净分 `totals`、按阶段（`opening` 开局下精 / `play` 局中抄庄 / `closing` 终局胡牌与上精）分组及逐笔 `transfers`、各家精分明细，以及是否存在 `winPending` 提示说明。
- **页面对局状态（内存态）**：保存当前 `Match` 的 `state`、已触发的开局下精摘要、终局结算结果、最近一步动作提示与自动推进定时器句柄；页签切换或查看规则弹窗时完整保留，不丢失本局记录（供 REQ-012 衔接）。

### 业务规则

| 条件 | 处理 |
|-----|------|
| 电脑胡牌决策 | 自摸、点炮胡、抢补杠胡时机下默认直接选择胡牌（不主动弃先胡后）。 |
| 电脑出牌决策 | 仅依据 `viewForSeat` 公开信息与本座手牌做确定性轻量决策：优先保护正副精牌不轻打；已听牌时基于公开可见牌扣除后的余张比较选择更优舍牌；未听牌时按轻量向听/搭子评分舍牌。 |
| 电脑吃碰杠决策 | 仅在明显推进成牌且不拆精、不破坏已听牌型时执行吃、碰、明杠、暗杠或补杠；其余情况选择 `pass` 过牌。 |
| 多人可胡窗口推进 | 在 `discard_response`（`hu` 层）与 `rob_kong_response` 窗口严格按 `responders`（来源座位逆时针顺序）依次处理：高优先级电脑先决策，若电脑胡牌则直接截胡终局不再打扰用户；轮到用户时暂停等待操作，用户选择「过」后再继续处理后续电脑。 |
| 开局下精展示 | 开局翻出上下翻后，在牌桌信息区展示上下翻牌、对应正副精及四家开局下精分摘要（可展开查看开局下精收付）。 |
| 胡牌终局结算 | 调用 `RoundScoring.settle` 结算「开局下精 + 抄庄（若发生）+ 终局胡牌 + 终局上精」。根据 `facts` 补全表内「德中德*」（`isGerman && !otherHandsHaveJing`）及闲家首摸精吊地胡（`精吊天胡／地胡` / `精吊德中德天胡／地胡`）映射，多候选取表内分值最高项。 |
| 臭庄终局结算 | 臭庄时调用 `RoundScoring.settle` 结算「开局下精 + 抄庄（若发生）+ 终局上精」，无胡牌分，明确标注终局原因为「臭庄」。 |
| 未核实项与待核降级 | 暂不计杠分，冲关沿用三家付款；若胡牌为抢补杠胡或表外组合导致缺表项，先让「开局下精 / 抄庄 / 终局上精」正常结算并展示收付，胡牌项单独标示「分值待核」与原因，不得因胡牌缺表项导致整局结算报错空白。 |
| 牌桌与移动端交互 | 新增顶部第 4 个导航页签「人机陪练」。手牌按花色自动排序（正副精角标高亮、新摸牌最右侧留空隙区分）；出牌采用「点击选牌 → 点确认出牌」防误触；底部操作栏提供胡/碰/杠/吃/过按钮，多种吃牌组合或多组可杠牌直接列出具体牌面供点选；电脑单步节拍约 350–450ms，并高亮最近打出或副露的牌。 |
| 终局亮牌与再来一局 | 胡牌或臭庄后自动摊开三位电脑的终局手牌与副露，展示分阶段逐笔收付及四家总净分，并提供「再来一局」按钮（可按设置或随机定庄开启新局）。 |

### 数据流/调用链路

1. **开局链路**：用户点击开始/再来一局 → 生成 136 张洗牌序列与开牌/翻牌骰点（或测试传入固定牌墙/骰点）→ `Match.create({ dealer, wall, dice, scoringTable })` → 用 `state.opening` 预计算开局下精摘要并渲染初始牌桌 → 触发回合调度器。
2. **调度与电脑决策链路**：调度器读取当前 `state.phase`：
   - `phase === "ended"` → 进入终局结算与亮牌展示（保证终局只结算一次）。
   - `phase === "turn"` → 若 `activeSeat === 0` 则渲染用户手牌与操作栏等待输入；否则延迟 350–450ms 后，取 `Match.viewForSeat(state, seat)` 交电脑策略选出合法动作并调用 `Match.applyAction`。
   - `phase === "discard_response"` / `"rob_kong_response"` → 按 `responders` 顺序找到首个未决策座位：若为座位 `0` 则暂停等待用户操作；否则延迟后由电脑通过 `viewForSeat` 决策并调用 `Match.applyAction`，循环推进。
3. **用户操作链路**：用户选牌确认出牌或点击胡/碰/杠/吃/过 → 组装带当前 `windowId` 的动作对象 → `Match.applyAction(state, action)` → 刷新牌桌与动态提示 → 交回调度器继续推进。
4. **终局结算链路**：读取 `state.opening` 与 `state.endResult` → 统计四家 `closingJing`、解析表内胡牌牌型/降级标注 → 调用 `RoundScoring.settle(round, scoringData)` → 渲染四家摊牌手牌、分阶段逐笔收付明细与总净分。

### 边界条件

- **多人同时可胡（含截胡）**：严格按 `responders` 顺序决策，防止先提交低优先级动作触发 `windowId` 递增导致界面窗口过期，且高优先级电脑胡牌时不无效询问用户。
- **定时器与视图切换竞态**：切换页签、重新开局或终局时必须清理挂起的电脑延迟定时器，防止旧局定时器向新局提交动作。
- **抢补杠胡或表外组合终局**：`RoundScoring.settle` 拆分计算已确认项（下精/抄庄/上精），胡牌项单独显示「分值待核」及牌型事实说明，确保结算面板仍能给出可核对的已确认收付。
- **无合法响应与空牌墙禁杠**：沿用 `Match.legalActions` 约束；可摸区为空时电脑与用户界面均不出现杠操作，末张无人胡牌后正常进入臭庄终局。
- **单页切签保留与无跨刷新持久化**：切到「出牌练习」「手牌分析」「错题本」或打开规则弹窗再返回「人机陪练」时，当前对局状态与终局结果完整保留；首版不写入 `localStorage` 做刷新恢复。
- **构建哈希一致性**：若未修改 `src/engine.js`，无需重新生成 `src/practice-solutions.json`；若修改 `src/engine.js`，必须运行 `node scripts/generate-practice.cjs` 同步哈希后再执行 `python3 scripts/build.py`。

### 涉及代码文件

| 文件 | 修改内容 |
|-----|---------|
| `src/match.js` | 核对并按需补全终局事实映射（表内「德中德*」与闲家首摸精吊地胡等候选映射） |
| `src/ai.js`（新增，或按方案命名） | 实现电脑对手只读 `viewForSeat` 的确定性决策策略及终局结算事实组装/桥接（复用 `RoundScoring.settle`） |
| `src/page.html` | 新增「人机陪练」第 4 个导航页签及牌桌、操作栏、开局下精与终局结算区域结构 |
| `src/app.js` | 接入牌局控制器、电脑节拍调度、移动端牌桌渲染、交互事件与分阶段结算展示，维护单页内存态 |
| `src/style.css` | 新增适配手机竖屏与桌面的牌桌、牌河、副露、手牌角标、操作栏及结算明细样式 |
| `scripts/build.py` | 将新增的电脑/对局桥接脚本合入 `dist/index.html` 单文件构建 |
| `tests/match.test.cjs` 或新增测试文件 | 覆盖至少一局完整胡牌与一局臭庄的端到端自动化验证、电脑全程无非法操作、136 张牌归属审计及结算明细与手算样例一致 |

### 补充说明

- 终局后在内存中保留完整 `state`（含 `opening`、`events`、`endResult`）与结算结果，便于后续 `REQ-012` 直接接入关键回合复盘。
- 规则第 6.5 节中尚未最终拍板的规则（杠分、出精独付冲关、抢补杠胡完整分表、表外组合公式）不在本需求中臆造数值，保持与 `REQ-003` 一致的保守口径并在界面上如实标明「分值待核」。

---

## 【技术方案】

### 改动范围
- 新增 `src/match-play.js`：纯逻辑模块（零 DOM 依赖），封装确定性洗牌开局、多方响应优先级调度、只读 `viewForSeat` 的电脑对手策略与终局结算桥接（复用 `RoundScoring.settle`）。
- 新增 `tests/match-play.test.cjs`：覆盖完整胡牌局、完整臭庄局、电脑视角隔离与零非法动作、136 张实体牌守恒、德中德/臭庄/抢杠待核/表外组合待核结算与手算样例比对。
- 修改 `src/page.html`、`src/app.js`、`src/style.css`：新增第 4 个导航页签「人机陪练」，实现手机竖屏优先的四家牌桌、开局下精摘要、电脑节拍推进、用户操作栏、终局亮牌与分阶段结算展示。
- 修改 `scripts/build.py`：将 `src/match-play.js` 合入 `dist/index.html` 单文件构建。
- 保持 `src/engine.js` 与 `src/scoring.js` 不变，避免破坏 `src/practice-solutions.json` 哈希校验与既有测试。

### 核心接口与实现要点
- `MatchPlay.createWall(seed)` / `MatchPlay.createMatch({ dealerMode, dealer, seed, wall, dice, scoringTable })`：基于 Mulberry32 PRNG 生成可复现牌墙与骰点并调用 `Match.create`。
- `MatchPlay.nextResponderSeat(state)`：按 `turn` / `discard_response` / `rob_kong_response` 的 `responders` 优先级返回下一位应行动座位，保证多人可胡按逆时针顺序裁定且无过期 `windowId`。
- `MatchPlay.chooseAction(view)`：仅消费 `Match.viewForSeat(state, seat)`，按「见胡必胡 → 精牌保护 → 公开余张听牌优先 → 轻量结构评分舍牌与条件吃碰杠」选出合法动作。
- `MatchPlay.settleOpening(state, scoringTable)` / `MatchPlay.countClosingJing(state)` / `MatchPlay.settleMatch(state, scoringTable)`：桥接 `Match` 开局/终局事实与 `RoundScoring.settle`，补全表内「德中德*」与闲家首摸精吊地胡映射；抢补杠胡及表外组合降级标示「分值待核」而不阻塞下精/抄庄/上精结算。
- 前端单页内存态 `matchSession` 维护当前局 `state`、结算结果与 `token`/`timerId` 防竞态，切签保留、终局自动摊牌并支持「再来一局」。

---

## 【技术方案审查记录】

### 第一轮：完整性与数据流检查
- 需求覆盖：已实现确定性洗牌开局、三位只读 `Match.viewForSeat` 的电脑对手、按逆时针优先级推进的多方响应调度、单页「人机陪练」四家牌桌与移动端交互、开局下精摘要、终局摊牌与调用 `RoundScoring.settle` 的分阶段结算（含德中德/精吊地胡映射、臭庄结算与抢补杠胡/表外组合「分值待核」降级）。
- 数据流：开局下精 → 逐轮推进（用户点选或电脑节拍决策）→ 终局一次性结算与摊牌；切签时清理挂起定时器并在内存中完整保留本局 `state` 与结算结果供 REQ-012 衔接。
- 代码一致性：未改动 `src/engine.js` 与 `src/scoring.js`，复用同一 `tileFace`、`renderScoreTotals` / `renderScoreTransfers` 与 `scoringData` 计分表，`dist/index.html` 单文件构建正常。

### 第二轮：质量检查与修复
- 发现并修复 1：用户点击手牌选牌时原逻辑会重绘 `#match-hand` DOM 导致键盘焦点丢失；已改为就地更新 `aria-pressed` 与提示/按钮禁用态，与出牌练习保持一致。
- 发现并修复 2：最右侧刚摸到的新牌原仅用外框区分，窄屏不够醒目；已补充左侧空隙（`margin-left`）与左上角「摸」标识。
- 发现并修复 3：终局结算若返回 `!settlement.ok` 原逻辑会静默隐藏结算区；已改为展示明确异常说明并保留「再来一局」入口。
- 验证：重新执行 `python3 scripts/build.py`、语法检查与 `node --test tests/*.test.cjs`，全部 31 项测试通过（含 12 局随机种子完整胡牌/臭庄自动对战与逐步 136 张实体牌守恒审计）。

---

## 【实施提交记录】

<!-- git commit 记录 -->

---

## 【经验总结】

- **精吊德国口径**：`Mahjong.evaluateWin` 在自摸精吊时，只要除单张吊将精牌外的四副面子均为本张，即判定为 `jingDiao*German`；在其余三家无上精时，闲家首摸精吊会准确映射至计分表的「精吊德中德天胡／地胡」。
- **避免向 `RoundScoring.settle` 传入 `naturalHand`**：实战中大七对可带副露或带精，`Match` 已通过 `Mahjong.evaluateWin` 校验牌型，结算桥接不传 `naturalHand` 可避免触发门清本张大七对的额外限制。
- **跨 realm 深度断言**：在 `node:vm` 沙箱中运行测试时，应先将数组/对象 JSON 序列化规整后再做 `assert/strict` 的 `deepEqual`。
- **零回归解耦**：把电脑对手与结算桥接独立在 `src/match-play.js` 并合入 `scripts/build.py`，无需修改 `src/engine.js`，可免于触发 `src/practice-solutions.json` 哈希变更。
