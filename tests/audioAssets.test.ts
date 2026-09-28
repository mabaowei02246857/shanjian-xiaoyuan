import { describe, expect, it } from 'vitest';

import {
  AMBIENT_BY_SEASON,
  DOOR_FILES,
  FISHING_FILES,
  GRASS_FILES,
  SFX,
  STEP_FILES,
} from '../src/data/sfx';

/**
 * 音频素材清单的一致性检查。
 *
 * 这里刻意**不检查文件是否存在**（测试环境没有 node:fs 的类型，且 public 目录
 * 不参与模块图）。文件是否真的加载到由运行时探针 `__SFX_MISSING__` 回答 ——
 * 它在浏览器里读真实的 audio cache，端到端跑一次即可，见 scripts/smoke.mjs。
 *
 * 本文件守的是另一类错误：**清单本身写得不对**（分组漏了、变体太少、
 * 名字带了扩展名、同一个文件被两个动作抢着用）。
 */

/** 收集清单里出现的全部文件名（用于查重与格式校验） */
function allFileNames(): string[] {
  const names: string[] = [];
  for (const m of Object.values(SFX)) {
    names.push(m.file);
    names.push(...(m.variants ?? []));
  }
  for (const m of Object.values(AMBIENT_BY_SEASON)) names.push(m.file);
  for (const group of Object.values(STEP_FILES)) names.push(...group);
  for (const group of Object.values(DOOR_FILES)) names.push(...group);
  names.push(...GRASS_FILES);
  for (const group of Object.values(FISHING_FILES)) names.push(...group);
  return names;
}

describe('音频清单的一致性', () => {
  it('文件名不带扩展名、不带路径分隔符', () => {
    // 播放代码是 `audio/${name}.mp3`，名字里再带 .mp3 就会变成 xxx.mp3.mp3
    for (const name of allFileNames()) {
      expect(name, `${name} 不该带扩展名`).not.toMatch(/\./);
      expect(name, `${name} 不该带路径分隔符`).not.toMatch(/[/\\]/);
      expect(name.length).toBeGreaterThan(0);
    }
  });

  it('不同动作之间不共用音频文件', () => {
    // 语义不同的动作如果共用同一个采样，玩家会以为其中一个没生效 ——
    // 这类问题很难靠肉眼 review 发现（清单里两行看着都对）。
    //
    // 注意查重按「动作组」而不是按文件：SFX 表内部允许复用
    // （买卖都放铜钱声是有意为之，同一个事件配多个音也正常）。
    const groups: Record<string, string[]> = {
      'step-grass': [...STEP_FILES.grass],
      'step-wood': [...STEP_FILES.wood],
      'step-sand': [...STEP_FILES.sand],
      'door-enter': [...DOOR_FILES.enter],
      'door-leave': [...DOOR_FILES.leave],
      'grass-cut': [...GRASS_FILES],
      cast: [...FISHING_FILES.cast],
      splash: [...FISHING_FILES.splash],
      bite: [...FISHING_FILES.bite],
      reel: [...FISHING_FILES.reel],
      静态音效: [...new Set(Object.values(SFX).map((m) => m.file))],
    };
    const owner = new Map<string, string>();
    const dup: string[] = [];
    for (const [group, files] of Object.entries(groups)) {
      for (const f of files) {
        const prev = owner.get(f);
        if (prev && prev !== group) dup.push(`${f}: ${prev} ↔ ${group}`);
        else owner.set(f, group);
      }
    }
    expect(dup, dup.join('; ')).toEqual([]);
  });

  it('脚步三组各有至少 2 个变体 —— 脚步是全场最高频的音效', () => {
    for (const surface of ['grass', 'wood', 'sand'] as const) {
      expect(STEP_FILES[surface].length, `${surface} 脚步变体不足`).toBeGreaterThanOrEqual(2);
    }
  });

  it('开关门、割草、钓鱼四声都有素材', () => {
    expect(DOOR_FILES.enter.length).toBeGreaterThan(0);
    expect(DOOR_FILES.leave.length).toBeGreaterThan(0);
    expect(GRASS_FILES.length).toBeGreaterThanOrEqual(2);
    for (const key of ['cast', 'splash', 'bite', 'reel'] as const) {
      expect(FISHING_FILES[key].length, `钓鱼缺 ${key}`).toBeGreaterThan(0);
    }
  });

  it('每条 mp3 音效都有文件、音量合理、且配了合成替身', () => {
    for (const [event, mapping] of Object.entries(SFX)) {
      expect(mapping.file, `${event} 缺文件名`).toBeTruthy();
      expect(mapping.volume, event).toBeGreaterThan(0);
      expect(mapping.volume, event).toBeLessThanOrEqual(1);
      // 合成替身的意义：单文件版（file://）加载不到 mp3，靠它出声。
      // 忘了配 → 那个动作在单文件版里彻底静音，而开发者（在 localhost）永远发现不了。
      expect(mapping.synth, `${event} 没配合成替身，单文件版会静音`).toBeTruthy();
    }
  });

  it('环境声覆盖八个节气且都是循环的', () => {
    const seasons = ['mangzhong', 'xiazhi', 'xiaoshu', 'dashu', 'liqiu', 'chushu', 'bailu', 'qiufen'];
    for (const s of seasons) {
      expect(AMBIENT_BY_SEASON[s], `${s} 缺环境声`).toBeDefined();
      expect(AMBIENT_BY_SEASON[s].loop, `${s} 的环境声应当循环`).toBe(true);
    }
  });
});
