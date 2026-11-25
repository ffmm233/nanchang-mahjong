# REQ-011-play-against-computers

> 3.2 · 电脑对手与单局结算：实现三位只读公开视角的电脑对手、单页人机陪练牌桌交互与复用 `RoundScoring.settle` 的单局结算。

---

## 基本信息

| 字段 | 值 |
|------|-----|
| **编号** | REQ-011 |
| **状态** | completed |
| **创建时间** | 2026-11-11 |
| **完成时间** | 2026-11-23 |
| **关联需求** | 所属阶段 [REQ-009](REQ-009-draft.md)、依赖 [REQ-010](REQ-010-run-match-turns.md)、依赖 [REQ-003](REQ-003-implement-round-scoring.md) |
| **业务模块** | 人机陪练 |

---

## 需求描述

### 原始需求

```
实现三位电脑对手和可操作的单人牌局界面，使用户能从发牌打到胡牌或臭庄并查看结算。
电脑根据自己的手牌及公开信息在合法动作中选择，无合法响应时自动过牌；页面展示牌河、已公开副露、座位与轮转并提供可用操作；终局调用同一结算能力逐项展示每家分数和收付。
```

### 需求确认

#### 术语定义
- **玩家视角与座位**：玩家固定坐下方座位 `0`（你），逆时针依次为下家（右，1）、对家（上，2）、上家（左，3）。
- **公开可见信息**：严格限定为 `Match.viewForSeat(state, seat)` 暴露的本座手牌与桌面公开信息，电脑严禁读取牌墙或他家暗牌。
- **终局上精**：终局时各家手牌（胡家含胡进张）与全部亮出副露中持有的上正精（2 分/张）与上副精（1 分/张）加权得分。
- **分值待核项**：计分表未录入或规则 6.5 节待核的胡牌项（如抢补杠胡、表外组合），单独标注「分值待核」且不阻塞下精/抄庄/上精结算。

#### 业务规则
- 电脑见胡必胡；舍牌优先保精并按公开余张听牌优先与轻量结构评分选择；吃碰杠仅在推进成牌且不拆精、不破坏听口时触发。
- 多人可胡窗口严格按 `responders` 逆时针顺序调度，高优先级电脑截胡时直接终局，轮到用户时暂停等待操作。
- 开局展示上下翻与四家开局下精摘要；胡牌与臭庄终局均调用 `RoundScoring.settle` 分阶段结算（开局下精、局中抄庄、终局胡牌与上精），自动摊开三位电脑终局手牌与副露并支持「再来一局」。
- 手机竖屏优先布局，出牌采用「点选牌 → 点确认出牌」防误触，底部操作栏展示胡/碰/杠/吃/过及多组吃杠选项；切签保留当前局内存状态。

#### 边界条件
- 切换页签、重新开局或终局时清理挂起定时器，防止旧局定时器竞态提交动作。
- 抢补杠胡或表外组合终局时，仍正常结算已确认项（下精/抄庄/上精）并在胡牌项标注「分值待核」。
- 内存中完整保留终局 `state` 与结算结果，供下游 REQ-012 关键回合复盘衔接。

### 需求理解

- **核心目标**：串联 REQ-010 的状态机与 REQ-003 的计分引擎，交付用户可直接在单文件网页中完整打完一局并查看分阶段结算的「人机陪练」功能。
- **主要改动**：新增 `src/match-play.js` 封装洗牌开局、调度、电脑策略与结算桥接；在 `src/page.html`、`src/app.js`、`src/style.css` 新增「人机陪练」页签与牌桌 UI；合入 `scripts/build.py` 并补充 `tests/match-play.test.cjs` 端到端测试。
- **影响范围**：不改动 `src/engine.js` 与 `src/scoring.js`，保持既有练习、手牌分析、错题本与计分能力零回归。

---

## 技术方案

### 改动范围

| 文件 | 改动类型 | 说明 |
|------|----------|------|
| `src/match-play.js` | 新增 | 零 DOM 依赖模块 `MatchPlay`：确定性洗牌开局、逆时针响应调度、只读 `viewForSeat` 电脑策略与结算桥接 |
| `src/page.html` | 修改 | 新增第 4 个导航页签「人机陪练」及四家牌桌、手牌、操作栏、开局下精与终局结算结构 |
| `src/app.js` | 修改 | 接入 `matchSession` 内存态、电脑节拍调度（350–450ms）、就地选牌交互、终局亮牌与分阶段结算展示 |
| `src/style.css` | 修改 | 新增适配手机竖屏与桌面的牌桌、牌河、副露、新摸牌角标、操作栏及结算明细样式 |
| `scripts/build.py` | 修改 | 将 `src/match-play.js` 合入 `dist/index.html` 单文件构建 |
| `tests/match-play.test.cjs` | 新增 | 覆盖多局随机种子胡牌/臭庄自动对战、只读视角隔离、136 张牌守恒、德中德/精吊地胡/抢杠待核结算与构建产物校验 |

### 实现思路

- `MatchPlay.createWall(seed)` / `createMatch` 基于 Mulberry32 生成可复现牌墙与骰点并调用 `Match.create`。
- `MatchPlay.nextResponderSeat(state)` 按阶段与 `responders` 优先级返回下一行动座位；`chooseAction(view)` 仅消费 `Match.viewForSeat` 选出合法动作。
- `MatchPlay.settleOpening` / `settleMatch` 桥接 `Match` 事实与 `RoundScoring.settle`，补全表内「德中德*」与闲家首摸精吊地胡映射，缺表项降级标注「分值待核」。

### 数据流

开局（`MatchPlay.createMatch` → `settleOpening` 渲染下精摘要）→ 轮转调度（`nextResponderSeat` → 玩家点选或电脑 `viewForSeat` + `chooseAction` → `Match.applyAction`）→ 终局（`settleMatch` → 摊牌与分阶段结算渲染）

---

## 关键代码

- `MatchPlay.createWall(seed)` / `MatchPlay.createMatch(options)`：确定性洗牌开局。
- `MatchPlay.nextResponderSeat(state)`：按逆时针优先级推进多方响应窗口。
- `MatchPlay.chooseAction(view)`：仅依据本座公开视角输出合法动作。
- `MatchPlay.settleOpening(state, scoringTable)` / `MatchPlay.settleMatch(state, scoringTable)`：桥接开局下精、抄庄、终局胡牌与上精结算。
- `matchSession`（`src/app.js`）：管理单页对局内存态、`token`/`timerId` 防竞态与切签状态保留。

---

## 业务规则

| 规则编号 | 规则描述 |
|----------|----------|
| R1 | 电脑对手仅读取 `Match.viewForSeat(state, seat)`，禁止访问牌墙或他家暗牌，且输出动作必属当前 `legalActions`。 |
| R2 | 多人可胡窗口按 `responders` 逆时针顺序推进，高优先级电脑截胡后直接终局。 |
| R3 | 终局一次性调用 `RoundScoring.settle`，胡牌局结「下精 + 抄庄 + 胡牌 + 上精」，臭庄局结「下精 + 抄庄 + 上精」。 |
| R4 | 抢补杠胡或表外组合终局降级标注「分值待核」，不阻塞已确认项目（下精/抄庄/上精）的收付展示。 |
| R5 | 页面采用点选确认出牌与节拍推进，切签保留当前对局与终局记录以衔接 REQ-012。 |

---

## 上下文信息

### 相关代码位置

| 功能 | 文件 | 方法/结构体 |
|------|------|-------------|
| 电脑对手与结算桥接 | `src/match-play.js` | `MatchPlay.createMatch`、`nextResponderSeat`、`chooseAction`、`settleOpening`、`settleMatch`、`runAutoMatch` |
| 人机陪练页面与控制器 | `src/app.js`、`src/page.html`、`src/style.css` | `matchSession`、牌桌渲染与结算展示 |
| 端到端与结算测试 | `tests/match-play.test.cjs` | 9 组专项测试（全量 31 项测试通过） |

---

## 备注

- **踩坑点**：选牌交互避免整块重绘 `#match-hand` DOM 以防丢失键盘焦点；结算桥接向 `RoundScoring.settle` 不传 `naturalHand`，避免实战带副露或带精的大七对触发门清本张限制。
- **注意事项**：完整技术方案与两轮自审记录保留在 [REQ-011-draft.md](REQ-011-draft.md)。

---

## 变更历史

| 时间 | 变更内容 |
|------|----------|
| 2026-11-11 | 需求创建 |
| 2026-11-23 | 需求确认、完成实现、两轮自审、复核通过并归档 |
