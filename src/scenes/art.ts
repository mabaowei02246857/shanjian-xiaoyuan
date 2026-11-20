/**
 * 美术统一出口。
 *
 * 实际实现按对象类别拆到 ./art/ 子目录（character / crop / scenery / npc / ground / item），
 * 本文件仅 re-export，供场景层按原路径 `./art` 引用，调用方零改动。
 *
 * 素材策略（批 0+1 试点后确立）：
 *   - 角色 / NPC / 作物 / 房屋 / 动物等主体仍由代码程序化生成，颜色走参数化调色板，
 *     可与节气色彩系统联动；
 *   - 杂物小物（草簇 / 石头 / 枯枝）自批 1 起接入 Kenney Tiny Farm 图集，素材优先；
 *     图集或帧号缺失时回退到程序化纹理（见 ./art/debrisAssets.ts），程序化代码首批保留；
 *   - 外部素材为 CC0 授权，登记见 public/assets/ATTRIBUTION.md。
 *
 * 本文件属于场景层（依赖 Phaser），符合 layering.test.ts 的分层约束。
 */

export * from './art/shared';
export * from './art/character';
export * from './art/crop';
export * from './art/scenery';
export * from './art/npc';
export * from './art/ground';
export * from './art/item';
export * from './art/debrisAssets';
export * from './art/yardStyle';
export * from './art/toolIcons';
export * from './art/charArt';
export * from './art/debrisArt';
export * from './art/propArt';
export * from './art/cropArt';
