/**
 * 音量设置 —— 背景音乐 / 环境声 / 音效三条通道 + 一个总音量（需求 9）。
 *
 * 为什么单独一个模块而不是塞进 SfxScene：音量是**跨场景的持久状态**
 * （游戏里调过以后，下次打开还要是那个音量），而场景会被反复创建销毁。
 * 这里只做「状态 + 持久化 + 变更广播」，不碰 Web Audio 的任何 API ——
 * 于是它可以在 Node 下单测，播放器只订阅变更。
 *
 * 分通道的理由：背景音乐是「氛围」、环境声是「场景」、音效是「反馈」，
 * 玩家想关掉的往往只是其中一类（比如嫌虫鸣吵，但不想失去操作反馈音）。
 */

import type { EventBus } from '../bus';
import type { KVStore } from './storage';

/** 四条音量通道。master 是总闸，其余三条各自还有独立音量 */
export type AudioChannel = 'master' | 'music' | 'ambient' | 'sfx';

export const AUDIO_CHANNELS: readonly AudioChannel[] = ['master', 'music', 'ambient', 'sfx'];

/** 通道的中文名，供设置面板显示 */
export const CHANNEL_LABELS: Record<AudioChannel, string> = {
  master: '总音量',
  music: '背景音乐',
  ambient: '环境声',
  sfx: '音效',
};

/** 档位：0 / 25 / 50 / 75 / 100%。用档位而不是连续滑块 —— 键盘与触屏都好操作 */
export const VOLUME_STEPS: readonly number[] = [0, 0.25, 0.5, 0.75, 1];

/**
 * 默认音量：音乐稍低（它是底噪），环境与音效给满。
 * 取值必须落在 VOLUME_STEPS 上 —— 否则面板显示 80% 时按一下「−」会直接跳到 75%，
 * 看起来像掉了一档多（这条由单测守住）。
 */
export const DEFAULT_VOLUMES: Record<AudioChannel, number> = {
  master: 0.75,
  music: 0.5,
  ambient: 1,
  sfx: 1,
};

export const AUDIO_SETTINGS_KEY = 'sjy.audio.v1';

export class AudioSettings {
  private values: Record<AudioChannel, number> = { ...DEFAULT_VOLUMES };

  constructor(
    private readonly bus: EventBus,
    private readonly store: KVStore,
  ) {
    this.restore();
  }

  /** 某通道自身的音量（0..1，不含总音量） */
  get(channel: AudioChannel): number {
    return this.values[channel];
  }

  /**
   * 某通道的最终音量 = 通道音量 × 总音量。
   * 播放器用这个值，设置面板显示「自身的音量」—— 两者分开，玩家调总音量时
   * 各通道的百分比不会被改掉。
   */
  effective(channel: Exclude<AudioChannel, 'master'>): number {
    return this.values[channel] * this.values.master;
  }

  /** 设为指定值（会被夹到最近的档位），并广播变更 */
  set(channel: AudioChannel, value: number): void {
    const stepped = nearestStep(value);
    if (this.values[channel] === stepped) return;
    this.values[channel] = stepped;
    this.persist();
    this.bus.emit('audio:volumeChanged', { channel, value: stepped });
  }

  /** 调到下一档（100% 之后回到 0），供「点一下就走一档」的按钮使用 */
  cycle(channel: AudioChannel): number {
    const idx = VOLUME_STEPS.indexOf(nearestStep(this.values[channel]));
    const next = VOLUME_STEPS[(idx + 1) % VOLUME_STEPS.length];
    this.set(channel, next);
    return next;
  }

  /** 全部恢复默认 */
  reset(): void {
    for (const ch of AUDIO_CHANNELS) {
      this.set(ch, DEFAULT_VOLUMES[ch]);
    }
  }

  toJSON(): Record<string, number> {
    return { ...this.values };
  }

  private persist(): void {
    try {
      this.store.set(AUDIO_SETTINGS_KEY, JSON.stringify(this.values));
    } catch {
      // 存不进去也不该影响播放 —— 音量失败最多是「下次要重调」
    }
  }

  private restore(): void {
    let raw: string | null = null;
    try {
      raw = this.store.get(AUDIO_SETTINGS_KEY);
    } catch {
      raw = null;
    }
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as Partial<Record<AudioChannel, number>>;
      for (const ch of AUDIO_CHANNELS) {
        const v = parsed[ch];
        if (typeof v === 'number' && Number.isFinite(v)) this.values[ch] = nearestStep(v);
      }
    } catch {
      // 坏数据就当没存过，保留默认值
    }
  }
}

/** 把任意 0..1 的值吸附到最近的档位 */
export function nearestStep(value: number): number {
  let best = VOLUME_STEPS[0];
  let bestDist = Infinity;
  for (const s of VOLUME_STEPS) {
    const d = Math.abs(s - value);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

/** 0.5 → "50%" */
export function formatVolume(value: number): string {
  return `${Math.round(value * 100)}%`;
}
