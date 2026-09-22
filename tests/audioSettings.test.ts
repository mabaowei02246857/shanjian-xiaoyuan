import { describe, expect, it } from 'vitest';

import { EventBus } from '../src/bus';
import { createMemoryStore } from '../src/systems/storage';
import {
  AUDIO_CHANNELS,
  AUDIO_SETTINGS_KEY,
  AudioSettings,
  DEFAULT_VOLUMES,
  nearestStep,
  formatVolume,
  VOLUME_STEPS,
} from '../src/systems/audioSettings';
import { BGM_BY_SEASON } from '../src/systems/bgmSynth';
import { SEASONS } from '../src/data/seasons';
import { collect } from './helpers';

/**
 * 音量设置（需求 9）。
 *
 * 这一层刻意与 Web Audio 解耦，于是可以在 Node 下完整验证：
 * 档位吸附、增减、跨通道混合、持久化往返、变更广播。
 */

function makeSettings(): { settings: AudioSettings; store: ReturnType<typeof createMemoryStore>; bus: EventBus } {
  const bus = new EventBus();
  const store = createMemoryStore();
  return { settings: new AudioSettings(bus, store), store, bus };
}

describe('音量设置 —— 档位与混合', () => {
  it('任意值都会吸附到最近的档位', () => {
    expect(nearestStep(0.1)).toBe(0);
    expect(nearestStep(0.38)).toBe(0.5);
    expect(nearestStep(0.62)).toBe(0.5);
    expect(nearestStep(0.9)).toBe(1);
    expect(nearestStep(-5)).toBe(0);
    expect(nearestStep(99)).toBe(1);
  });

  it('默认值合法且落在档位上', () => {
    for (const ch of AUDIO_CHANNELS) {
      expect(VOLUME_STEPS).toContain(DEFAULT_VOLUMES[ch]);
    }
  });

  it('通道音量 × 总音量 = 最终音量', () => {
    const { settings } = makeSettings();
    settings.set('master', 0.5);
    settings.set('music', 0.5);
    expect(settings.effective('music')).toBeCloseTo(0.25);
    // 总音量不影响通道自身的档位（面板上显示的百分比不变）
    expect(settings.get('music')).toBe(0.5);
  });

  it('cycle 依次走档并在 100% 之后回到 0', () => {
    const { settings } = makeSettings();
    settings.set('sfx', 0);
    expect(settings.cycle('sfx')).toBe(0.25);
    expect(settings.cycle('sfx')).toBe(0.5);
    expect(settings.cycle('sfx')).toBe(0.75);
    expect(settings.cycle('sfx')).toBe(1);
    expect(settings.cycle('sfx')).toBe(0);
  });

  it('设为同一个值不重复广播（避免无意义的刷新）', () => {
    const { settings, bus } = makeSettings();
    const events = collect(bus, 'audio:volumeChanged');
    settings.set('master', 0.5);
    settings.set('master', 0.5);
    expect(events.length).toBe(1);
  });

  it('变更会广播通道与值', () => {
    const { settings, bus } = makeSettings();
    const events = collect(bus, 'audio:volumeChanged');
    settings.set('ambient', 0.25);
    expect(events[0].channel).toBe('ambient');
    expect(events[0].value).toBe(0.25);
  });

  it('持久化：新实例能读回上次的设置', () => {
    const { settings, store, bus } = makeSettings();
    settings.set('music', 0.25);
    settings.set('master', 1);

    const restored = new AudioSettings(bus, store);
    expect(restored.get('music')).toBe(0.25);
    expect(restored.get('master')).toBe(1);
  });

  it('坏数据不会让设置崩掉，回落到默认值', () => {
    const bus = new EventBus();
    const store = createMemoryStore();
    store.set(AUDIO_SETTINGS_KEY, '{"music": "大声"}');
    const settings = new AudioSettings(bus, store);
    expect(settings.get('music')).toBe(DEFAULT_VOLUMES.music);
  });

  it('reset 恢复全部默认', () => {
    const { settings } = makeSettings();
    settings.set('music', 0);
    settings.set('master', 0);
    settings.reset();
    for (const ch of AUDIO_CHANNELS) {
      expect(settings.get(ch)).toBe(DEFAULT_VOLUMES[ch]);
    }
  });

  it('formatVolume 显示整数百分比', () => {
    expect(formatVolume(0.5)).toBe('50%');
    expect(formatVolume(0)).toBe('0%');
    expect(formatVolume(1)).toBe('100%');
  });
});

describe('背景音乐 —— 节气气质表（需求 9）', () => {
  it('八个节气都有对应的音乐气质', () => {
    for (const season of SEASONS) {
      expect(BGM_BY_SEASON[season.id]).toBeDefined();
    }
  });

  it('参数都在合理范围：速度 0.3–1.5 秒/拍，根音在可听的乐音区', () => {
    const moods = Object.values(BGM_BY_SEASON);
    for (const m of moods) {
      expect(m.beat).toBeGreaterThan(0.3);
      expect(m.beat).toBeLessThan(1.5);
      expect(m.root).toBeGreaterThan(100);
      expect(m.root).toBeLessThan(500);
      expect(m.span).toBeGreaterThan(0);
    }
  });

  it('入秋后整体比盛夏更慢更低 —— 「节气变了，音乐也跟着变」是可检验的', () => {
    const summer = BGM_BY_SEASON.xiazhi;
    const autumn = BGM_BY_SEASON.qiufen;
    expect(autumn.beat).toBeGreaterThan(summer.beat);
    expect(autumn.root).toBeLessThan(summer.root);
  });
});
