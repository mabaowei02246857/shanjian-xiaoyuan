/**
 * 程序化美术统一出口。
 *
 * 实际实现按对象类别拆到 ./art/ 子目录（character / crop / scenery / npc / ground / item），
 * 本文件仅 re-export，供场景层按原路径 `./art` 引用，调用方零改动。
 *
 * 为什么用代码画，而不是引入图片素材：
 *   1. **零授权负担** —— 全部程序化生成，未引入外部图片素材；
 *   2. **风格天然统一** —— 所有元素出自同一套调色板与同一套绘制规则；
 *   3. **能与节气色彩系统联动** —— 颜色是参数而不是画死的像素；
 *   4. **体积零增加** —— 纹理在运行时生成，不进构建产物。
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
