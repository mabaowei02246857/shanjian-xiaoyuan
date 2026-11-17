import { describe, expect, it } from 'vitest';

import {
  SHEET_OUTLINE,
  TINY_FARM_DEBRIS,
  TINY_FARM_SHEET,
  WEED_OUTLINE_TINT,
  allDebrisFrames,
  type DebrisAssetKind,
} from '../src/data/assets';

/**
 * 图形素材清单的一致性检查（批0 护栏）。
 *
 * 与 audioAssets.test.ts 同一思路：这里刻意**不检查 PNG 文件是否存在**
 * （public 目录不参与模块图）。文件是否真的加载到由运行时探针
 * `__SJY__.assetTextures` 回答 —— 它在浏览器里读真实纹理缓存，端到端跑一次
 * smoke 即可，见 scripts/smoke.mjs。
 *
 * 本文件守的是另一类错误：**清单本身写得不对**（帧号越界、同一格被两类杂物
 * 抢着用、图集切分尺寸写错）。
 */

describe('图形素材清单的一致性', () => {
  it('图集元数据完整：key、路径带 .png、单格 16px、共 132 帧', () => {
    expect(TINY_FARM_SHEET.key.length).toBeGreaterThan(0);
    expect(TINY_FARM_SHEET.url, '路径应带扩展名，便于 load.spritesheet 直接取').toMatch(/\.png$/);
    expect(TINY_FARM_SHEET.frameWidth).toBe(16);
    expect(TINY_FARM_SHEET.frameHeight).toBe(16);
    expect(TINY_FARM_SHEET.frameCount).toBe(132);
  });

  it('每类杂物都登记了至少一个帧号', () => {
    for (const kind of Object.keys(TINY_FARM_DEBRIS) as DebrisAssetKind[]) {
      expect(TINY_FARM_DEBRIS[kind].length, `${kind} 缺素材帧号`).toBeGreaterThan(0);
    }
  });

  it('帧号都是 0..131 之间的整数', () => {
    for (const frame of allDebrisFrames()) {
      expect(Number.isInteger(frame), `帧号 ${frame} 不是整数`).toBe(true);
      expect(frame, `帧号 ${frame} 越界`).toBeGreaterThanOrEqual(0);
      expect(frame, `帧号 ${frame} 越界`).toBeLessThan(TINY_FARM_SHEET.frameCount);
    }
  });

  it('不同杂物类别不共用同一帧格', () => {
    const owner = new Map<number, string>();
    const dup: string[] = [];
    for (const [kind, frames] of Object.entries(TINY_FARM_DEBRIS)) {
      for (const frame of frames) {
        const prev = owner.get(frame);
        if (prev && prev !== kind) dup.push(`#${frame}: ${prev} ↔ ${kind}`);
        else owner.set(frame, kind);
      }
    }
    expect(dup, dup.join('; ')).toEqual([]);
  });

  it('草簇变体数与程序化三变体对齐（A 单株 / B 双株 / C 矮簇）', () => {
    expect(TINY_FARM_DEBRIS.weed.length).toBeGreaterThanOrEqual(3);
  });

  it('列数与总帧数自洽；草描边重着色为绿系且区别于深褐紫原色', () => {
    expect(TINY_FARM_SHEET.columns * 11).toBe(TINY_FARM_SHEET.frameCount);
    const r = (WEED_OUTLINE_TINT >> 16) & 255;
    const g = (WEED_OUTLINE_TINT >> 8) & 255;
    const b = WEED_OUTLINE_TINT & 255;
    expect(g, '目标描边应为绿系（G 通道最大）').toBeGreaterThanOrEqual(r);
    expect(g, '目标描边应为绿系（G 通道最大）').toBeGreaterThanOrEqual(b);
    expect(WEED_OUTLINE_TINT).not.toBe(SHEET_OUTLINE);
  });
});
