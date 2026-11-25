# REQ-009-single-player-match

> 阶段三 · 单机人机陪练

| 字段 | 值 |
| --- | --- |
| 编号 | REQ-009 |
| 状态 | completed |
| 创建时间 | 2026-11-11 |
| 完成时间 | 2026-11-24 |
| 关联需求 | 子需求 [REQ-010](REQ-010-run-match-turns.md)、[REQ-011](REQ-011-play-against-computers.md)、[REQ-012](REQ-012-review-match-decisions.md)，参考 [REQ-003](REQ-003-implement-round-scoring.md)、[REQ-005](REQ-005-focused-training.md) |
| 业务模块 | 人机陪练 |

## 需求与实现

交付单人对抗三位电脑对手的完整南昌麻将牌局闭环，涵盖牌局轮转与合法动作状态机、公开视角电脑策略、单页交互与分阶段计分结算，以及终局关键回合复盘。三个子需求均已验收归档。

| 子需求 | 已交付能力 |
| --- | --- |
| [REQ-010 · 牌局轮转与合法操作](REQ-010-run-match-turns.md) | 136 张牌守恒的纯逻辑单局状态机 `Match`，覆盖开局上下翻、摸打、吃/碰/明杠/暗杠/补杠、抢补杠胡、胡>碰杠>吃响应优先级、弃先胡后、抄庄、臭庄及动作前视角快照 `viewForSeat`。 |
| [REQ-011 · 电脑对手与单局结算](REQ-011-play-against-computers.md) | 仅读取公开视角快照的三位电脑策略 `MatchPlay`、手机竖屏优先单页牌桌交互、复用 `RoundScoring.settle` 的开局下精/抄庄/胡牌/终局上精结算，以及待核牌型降级提示与终局摊牌。 |
| [REQ-012 · 关键回合复盘](REQ-012-review-match-decisions.md) | 纯逻辑复盘模块 `MatchReview`，仅基于决策前 `snapshot` 筛选玩家胡牌时机、门清/带副露听牌出牌取舍与吃碰杠决策，支持终局列表跳转、上下切换、空状态提示及门清 14 张回合一键带入手牌分析。 |

## 技术方案

固定种子或随机洗牌开局 → `Match` 状态机驱动轮转并记录每步 `snapshot` 与 `action` → `MatchPlay` 调度三位电脑只读公开视角决策 → 终局同步调用 `MatchPlay.settleMatch` 与 `MatchReview.buildReview` 产出同局结算与复盘 → 合入 `dist/index.html` 单文件交付。

| 代码位置 | 职责 |
| --- | --- |
| [match.js](../../../src/match.js) | 单局状态机、合法动作枚举、视角隔离与完整事件快照。 |
| [match-play.js](../../../src/match-play.js) | 洗牌开局、逆时针调度、电脑公开视角策略与计分结算桥接。 |
| [match-review.js](../../../src/match-review.js) | 基于同局事件快照的关键回合筛选、门清与带副露听口余张复核。 |
| [app.js](../../../src/app.js) · [page.html](../../../src/page.html) · [style.css](../../../src/style.css) | 人机陪练牌桌交互、终局结算摊牌、关键回合复盘与手牌分析联动。 |
| [build.py](../../../scripts/build.py) · [index.html](../../../dist/index.html) | 单文件离线页面构建与产物。 |

## 阶段验收

2026-11-24 完成阶段三全部子需求交付与复核。全量 38 项 Node 自动化测试（含状态机 6 项、人机对战与结算 9 项、关键回合复盘 7 项及阶段一/二既有 16 项）全部通过，零回归；单文件构建产物 `dist/index.html` 与源码保持一致，三个子需求的归档、草稿与索引链接齐全。[完整草稿记录](REQ-009-draft.md) · [阶段验收清单](REQ-009-tasks.md) · [阶段技术设计](REQ-009-design.md)

注：REQ-012 复盘界面已通过单元测试与单文件构建核验，因运行环境限制尚未在真实浏览器中手动点击核对视觉排版。

## 经验

- 状态机在每次合法动作前保存 `Match.viewForSeat(state, seat)` 只读快照，使电脑决策与终局复盘天然共享同一份公开信息边界，避免信息泄露。
- `state.events` 中记录的动作字段与 `legalActions` 存在细微差异（如牌对象 `{ id, tile }` 与数字牌号、`bu_kong_declare` 与 `bu_kong`），消费事件流时统一归一化取值可减少分叉与回归。

## 变更历史

| 日期 | 内容 |
| --- | --- |
| 2026-11-11 | 建立阶段三及 REQ-010、REQ-011、REQ-012 三个子需求。 |
| 2026-11-23 | 完成并归档 REQ-010、REQ-011。 |
| 2026-11-24 | 完成并归档 REQ-012，阶段三全部子需求齐备并归档。 |
