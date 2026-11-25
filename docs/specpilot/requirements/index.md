# 需求索引

> 记录所有 SpecPilot 需求的状态、时间和关联关系。新需求插入到 `REQ-000` 上方。

---

## 需求总览

| 编号 | 描述 | 状态 | 创建时间 | 完成时间 | 关联需求 | 业务模块 |
|------|------|------|----------|----------|----------|----------|
| REQ-001 | [阶段一 · 补齐黄金岛计分](REQ-001-scoring-foundation.md) | ✅ completed | 2026-11-11 | 2026-11-11 | 子需求 REQ-002、子需求 REQ-003、子需求 REQ-004 | 计分 |
| REQ-002 | [1.1 · 整理计分图与手算牌例](REQ-002-verify-scoring-rules.md) | ✅ completed | 2026-11-11 | 2026-11-11 | 所属阶段 REQ-001 | 计分 |
| REQ-003 | [1.2 · 实现单局计分](REQ-003-implement-round-scoring.md) | ✅ completed | 2026-11-11 | 2026-11-11 | 所属阶段 REQ-001、依赖 REQ-002 | 计分 |
| REQ-004 | [1.3 · 把计分接入出牌解析](REQ-004-show-scoring-in-practice.md) | ✅ completed | 2026-11-11 | 2026-11-11 | 所属阶段 REQ-001、依赖 REQ-003、参考 REQ-002 | 计分 |
| REQ-005 | [阶段二 · 专项训练](REQ-005-focused-training.md) | ✅ completed | 2026-11-11 | 2026-11-19 | 子需求 REQ-006、子需求 REQ-007、子需求 REQ-008、参考 REQ-001 | 专项训练 |
| REQ-006 | [2.1 · 手牌录入与听胡分析](REQ-006-analyze-custom-hands.md) | ✅ completed | 2026-11-11 | 2026-11-11 | 所属阶段 REQ-005 | 专项训练 |
| REQ-007 | [2.2 · 题库分类与专项练习](REQ-007-add-topic-practice.md) | ✅ completed | 2026-11-11 | 2026-11-12 | 所属阶段 REQ-005、参考 REQ-006 | 专项训练 |
| REQ-008 | [2.3 · 错题记录与重练](REQ-008-retry-missed-questions.md) | ✅ completed | 2026-11-11 | 2026-11-19 | 所属阶段 REQ-005、依赖 REQ-007 | 专项训练 |
| REQ-009 | [阶段三 · 单机人机陪练](REQ-009-single-player-match.md) | ✅ completed | 2026-11-11 | 2026-11-24 | 子需求 REQ-010、子需求 REQ-011、子需求 REQ-012、参考 REQ-003、参考 REQ-005 | 人机陪练 |
| REQ-010 | [3.1 · 牌局轮转与合法操作](REQ-010-run-match-turns.md) | ✅ completed | 2026-11-11 | 2026-11-23 | 所属阶段 REQ-009 | 人机陪练 |
| REQ-011 | [3.2 · 电脑对手与单局结算](REQ-011-play-against-computers.md) | ✅ completed | 2026-11-11 | 2026-11-23 | 所属阶段 REQ-009、依赖 REQ-010、依赖 REQ-003 | 人机陪练 |
| REQ-012 | [3.3 · 关键回合复盘](REQ-012-review-match-decisions.md) | 🔄 iterated | 2026-11-11 | 2026-11-24 | 所属阶段 REQ-009、依赖 REQ-011、参考 REQ-006 | 人机陪练 |
| REQ-013 | [关键回合复盘增强](REQ-013-enhance-match-review.md) | ✅ completed | 2026-11-24 | 2026-11-25 | 迭代自 REQ-012、参考 REQ-003、参考 REQ-006 | 人机陪练 |
| REQ-000 | 模板（不要删除） | template | - | - | - | - |

---

## 需求关联

关联类型：

- `迭代自`：新需求是旧需求的升级版本
- `参考`：新需求参考旧需求实现或规则
- `关联`：两个需求存在业务关联
- `依赖`：新需求依赖旧需求先完成

关联记录：

- [计分阶段](REQ-001-scoring-foundation.md)与三个子需求已归档。REQ-003 依赖 REQ-002 的规则与牌例。REQ-004 依赖 REQ-003 的结算结果，并参考 REQ-002 的规则文档。特殊情形的待核项见[规则文档第 6 节](../../南昌麻将规则.md#6-计分)。
- [专项训练阶段](REQ-005-focused-training.md)及其子需求 [REQ-006](REQ-006-analyze-custom-hands.md)、[REQ-007](REQ-007-add-topic-practice.md) 和 [REQ-008](REQ-008-retry-missed-questions.md) 已全部归档。REQ-008 使用 REQ-007 的固定题号和判题结果。涉及计分的专项题引用阶段一已确认的规则。
- [人机陪练阶段](REQ-009-single-player-match.md)及其子需求 [REQ-010](REQ-010-run-match-turns.md)、[REQ-011](REQ-011-play-against-computers.md) 和 [REQ-012](REQ-012-review-match-decisions.md) 已全部归档。REQ-011 依赖 REQ-010 和 REQ-003，REQ-012 依赖 REQ-011 并参考 REQ-006。
- [REQ-013 关键回合复盘增强](REQ-013-enhance-match-review.md) 迭代自 [REQ-012](REQ-012-review-match-decisions.md)（已标记为 `iterated`），并参考 [REQ-003](REQ-003-implement-round-scoring.md) 的计分表与 [REQ-006](REQ-006-analyze-custom-hands.md) 的手牌分析口径，已归档。

---

## 状态速查

| 状态 | 说明 |
|------|------|
| `template` | 模板文件 |
| `draft` | 草稿 |
| `confirming` | 确认中 |
| `confirmed` | 已确认 |
| `in_progress` | 开发中 |
| `dev_completed` | 开发完成，待归档 |
| `completed` | 已完成并归档 |
| `cancelled` | 已取消 |
| `iterated` | 已被后续需求迭代 |

---

## Codex 操作规则

- 新需求编号从 `REQ-001` 开始递增。
- 新需求行插入到 `REQ-000` 上方。
- `created_at` 使用当前日期。
- 状态变化必须同步更新本索引。
- 归档时补充完成时间、业务模块和关联记录。

