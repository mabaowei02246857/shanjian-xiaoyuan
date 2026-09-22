/**
 * 背景音乐合成器（需求 9）。
 *
 * 为什么自己合成而不是引入 mp3：
 *   1. **版权干净**：音符由代码实时生成，不存在授权问题，也不必随包分发音频；
 *   2. **贴合主题**：用五声音阶（宫商角徵羽）—— 这正是「二十四节气」这套
 *      本土化设定的听觉对应物；节气变了，调式、速度、音域跟着变；
 *   3. **体积为零**：单文件版要塞进 U 盘演示，几 MB 的循环音乐是纯负担。
 *
 * 声音结构（刻意简单，但求耐听）：
 *   - 旋律：每拍一个音，五声音阶上「邻近游走」（不跳进），约两成概率休止；
 *   - 低音：每 4 拍一个长音铺底，给旋律一个根；
 *   - 音色：三角波过 1.8kHz 低通 + 指数衰减包络 —— 接近拨弦/木琴的听感，
 *     与「农事」的木质、干净的气质一致。
 *
 * 本类直接操作 Web Audio 的 AudioContext（Phaser 的 sound 管理器不暴露
 * 「持续生成音符」的能力），但**不自己管音量**：输出节点由调用方注入，
 * 音量设置统一走 audioSettings 的音乐通道。
 */

import type { SeasonId } from '../types/game';

/** 一个节气的音乐气质 */
export interface BgmMood {
  /** 根音频率（Hz）。整体音高：初夏清亮、深秋低回 */
  root: number;
  /** 每拍时长（秒）。越小越活泼 */
  beat: number;
  /** 旋律在音阶上的游走范围（下标上限） */
  span: number;
}

/**
 * 五声音阶（宫商角徵羽 + 高八度重复）相对根音的半音数。
 * 只含这五个音，随便怎么组合都不会难听 —— 这也是它适合程序化生成的原因。
 */
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

/**
 * 八节气 → 音乐气质。
 * 初夏轻快、盛夏明亮，入秋后速度放慢、音区下沉，深秋用最低的音。
 */
export const BGM_BY_SEASON: Record<SeasonId, BgmMood> = {
  mangzhong: { root: 261.63, beat: 0.58, span: 7 }, // C4 5 月：新绿、轻快
  xiazhi: { root: 293.66, beat: 0.52, span: 8 }, // D4 盛夏：最明亮
  xiaoshu: { root: 293.66, beat: 0.5, span: 9 }, // D4 大暑前：最热闹
  dashu: { root: 261.63, beat: 0.6, span: 7 }, // C4 大暑：热到极点后回落
  liqiu: { root: 233.08, beat: 0.66, span: 6 }, // A#3 立秋：转稳
  chushu: { root: 220.0, beat: 0.72, span: 6 }, // A3 处暑：从容
  bailu: { root: 196.0, beat: 0.78, span: 5 }, // G3 白露：低回
  qiufen: { root: 196.0, beat: 0.84, span: 4 }, // G3 秋分：最静
};

export class BgmSynth {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private mood: BgmMood | null = null;
  /** 旋律游走的当前位置（音阶下标） */
  private cursor = 2;
  /** 已播的拍数（用来每 4 拍铺一次低音） */
  private beats = 0;
  private playing = false;

  constructor(
    private readonly ctx: AudioContext,
    /** 音乐总输出（音量设置挂在它上面） */
    private readonly out: GainNode,
  ) {}

  get isPlaying(): boolean {
    return this.playing;
  }

  /** 开始播放某个节气的音乐 */
  start(seasonId: SeasonId): void {
    this.mood = BGM_BY_SEASON[seasonId] ?? BGM_BY_SEASON.mangzhong;
    if (this.playing) return;
    this.playing = true;
    this.beats = 0;
    this.tick();
  }

  /** 换季：只改气质，循环在下一拍自然接上（不做淡入淡出，音量本来就低） */
  setSeason(seasonId: SeasonId): void {
    this.mood = BGM_BY_SEASON[seasonId] ?? this.mood;
  }

  stop(): void {
    this.playing = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  // -------------------------------------------------------------------------
  // 内部：逐拍调度
  // -------------------------------------------------------------------------

  private tick(): void {
    if (!this.playing || !this.mood) return;
    const mood = this.mood;
    const now = this.ctx.currentTime;

    // 旋律：约两成概率休止（留白让循环不腻），否则在音阶上邻近游走
    if (Math.random() > 0.2) {
      this.cursor = this.walk(this.cursor, mood.span);
      const semi = PENTATONIC[Math.min(this.cursor, PENTATONIC.length - 1)];
      this.note(mood.root * 2 ** (semi / 12), now, mood.beat * 1.6, 0.16);
    }

    // 低音铺底：每 4 拍一次，音量更小、衰减更长
    if (this.beats % 4 === 0) {
      this.note(mood.root / 2, now, mood.beat * 5, 0.1, 'sine');
    }

    this.beats += 1;
    this.timer = setTimeout(() => this.tick(), mood.beat * 1000);
  }

  /** 音阶上的邻近游走：每次移动 -2..+2 步，并夹在范围内 */
  private walk(from: number, span: number): number {
    const step = Math.floor(Math.random() * 5) - 2;
    const next = from + step;
    if (next < 0) return 1;
    const hi = Math.min(span, PENTATONIC.length - 1);
    if (next > hi) return hi - 1;
    return next;
  }

  /** 合成一个音：振荡器 → 低通 → 指数衰减包络 → 音乐总线 */
  private note(freq: number, at: number, duration: number, peak: number, type: OscillatorType = 'triangle'): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;

    const gain = this.ctx.createGain();
    // 快起慢落：起音 12ms 避免爆音，其余时间指数衰减到接近 0
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.out);

    osc.start(at);
    osc.stop(at + duration + 0.02);
    // 播完自动断开，避免长跑后节点堆积
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }
}
