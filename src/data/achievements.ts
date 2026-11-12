import type { CollectionGroup } from './items';

/**
 * 成就 / 里程碑定义（A7 图鉴与成就）。
 *
 * 与 `tasks.ts` 同一思路：把给玩家看的成就句子翻译成可由收集记录与累计收入
 * 判定的条件，定义集中在数据层，系统层只做判定，测试可逐条断言。
 *
 * 两类成就：
 *   - `collection`：由图鉴收集记录派生（首次获得某类、某类集齐、全收集）；
 *   - `earned`：由累计收入派生（口径 B：本局累计入账，不含开局启动资金）。
 *
 * 阈值是保守起步值，后续平衡调参只改这张表。
 */

export type AchievementKind = 'collection' | 'earned';

export interface AchievementDef {
  /** 稳定标识，存档与事件载荷都以它为准 */
  id: string;
  /** 成就名，面板与解锁 toast 直接展示 */
  label: string;
  kind: AchievementKind;
  /** 收集类：目标分组；省略表示跨全部分组 */
  group?: CollectionGroup;
  /** 收集类：true = 该组全收集；省略/false = 该组至少有一件 */
  groupAll?: boolean;
  /** 收入类：累计收入阈值（文）；收集类省略 */
  earnedRequired?: number;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first-crop', label: '初次下田 · 收获第一种作物', kind: 'collection', group: 'crop' },
  { id: 'first-fish', label: '初钓一尾', kind: 'collection', group: 'fish' },
  { id: 'first-forage', label: '林间拾获', kind: 'collection', group: 'forage' },
  { id: 'first-processed', label: '初试加工', kind: 'collection', group: 'processed' },
  { id: 'crop-all', label: '作物图鉴集齐', kind: 'collection', group: 'crop', groupAll: true },
  { id: 'collection-all', label: '图鉴全收集', kind: 'collection', groupAll: true },
  { id: 'earn-100', label: '第一桶金 · 累计收入 100 文', kind: 'earned', earnedRequired: 100 },
  { id: 'earn-300', label: '勤劳致富 · 累计收入 300 文', kind: 'earned', earnedRequired: 300 },
  { id: 'earn-600', label: '家有余粮 · 累计收入 600 文', kind: 'earned', earnedRequired: 600 },
];
