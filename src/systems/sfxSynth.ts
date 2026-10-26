/**
 * 程序化音效合成器。
 *
 * ─── 为什么需要它 ─────────────────────────────────────────────────────────
 * 项目原来只有 11 个 mp3 音效（锄地/播种/浇水/收获/买卖/点击 + 4 个环境声），
 * 而且**单文件版（file:// 双击打开）加载不到这些文件** —— 于是玩家那边
 * 走路、开门、割草、钓鱼**一个动作都没有声音**，反馈全落在画面上。
 *
 * 补素材有两条路：再去找 CC0 音频，或者用代码合成。选后者：
 *   1. **任何环境都能响**：不依赖网络、不依赖文件，单文件版照样有动作音；
 *   2. **零体积零版权**：音符与噪声都是算出来的，不必随包分发、不必登记授权；
 *   3. **可参数化**：脚步要按地形换质感（屋里木板 / 院子草地 / 河岸沙地）、
 *      抛竿要含蓄力力度——这些用现成 mp3 反而难做，合成信手拈来。
 *
 * 代价是音色不如真实录音「厚」。所以策略是**并存**：
 *   - 有 mp3 的动作（锄地/播种/浇水/收获/买卖/点击）优先放 mp3，音质更好；
 *   - mp3 不存在时（单文件版）回落到这里的同名合成音，**保证一定有反馈**；
 *   - 新增的动作（脚步/开门/割草/抛竿/入水/咬钩/收线）本来就无素材，直接用合成。
 *
 * ─── 实现要点 ─────────────────────────────────────────────────────────────
 * 所有音效都由两种基本材料搭出来：
 *   - **噪声 burst**：过带通/低通/高通滤波 + 短包络 → 摩擦感（脚步、割草、水声、沙沙）
 *   - **正弦/方波音**：带频率滑移与衰减 → 音高感（铜钱、提示音、水花的下沉）
 * 为了让重复播放不呆板（脚步最容易暴露），每个音的频率与噪声起始点都做 ±8% 抖动。
 */

import type { SynthSfx } from '../data/sfx';

/** 白噪声缓存的长度（秒）。脚步声最长 0.1s，2 秒足够反复取用 */
const NOISE_SECONDS = 2;

export class SfxSynth {
  /** 白噪声源，只生成一次反复复用（每次播放随机取起点，避免听起来一样） */
  private readonly noise: AudioBuffer;

  constructor(
    private readonly ctx: AudioContext,
    /** 音效总输出（音量设置挂在它上面） */
    private readonly out: GainNode,
  ) {
    this.noise = this.makeNoise();
  }

  /**
   * 播放一个合成音效。**绝不抛异常** —— 音频出问题不该影响游戏，
   * 这是从「单文件版缺音频导致场景崩溃」那次事故留下的纪律。
   */
  play(name: SynthSfx, volume = 1): void {
    try {
      const at = this.ctx.currentTime + 0.001;
      const v = Math.max(0, Math.min(1, volume));
      if (v === 0) return;
      this.render(name, at, v);
    } catch {
      // 静默失败：没声音是小损失，崩掉游戏是致命的
    }
  }

  // -------------------------------------------------------------------------
  // 基本材料
  // -------------------------------------------------------------------------

  private makeNoise(): AudioBuffer {
    const len = Math.floor(this.ctx.sampleRate * NOISE_SECONDS);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  /**
   * 一段经过滤波的噪声 —— 摩擦类音效（脚步、割草、水、沙沙）的基本材料。
   *
   * @param at      起始 audio clock 时间
   * @param dur     时长（秒）
   * @param opts.filter  滤波类型与中心/截止频率，可选到频率目标做扫频
   */
  private burst(
    at: number,
    dur: number,
    opts: {
      type?: BiquadFilterType;
      freq: number;
      freqTo?: number;
      q?: number;
      peak: number;
      /** 包络形状：'hit' 瞬间起（脚步）/ 'soft' 温起（水声） */
      shape?: 'hit' | 'soft';
    },
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    // 随机起点：同一段噪声反复播放听不出重复
    const offset = Math.random() * (NOISE_SECONDS - dur - 0.01);

    const filter = this.ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.setValueAtTime(opts.freq, at);
    if (opts.freqTo !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqTo), at + dur);
    }
    if (opts.q !== undefined) filter.Q.value = opts.q;

    const gain = this.ctx.createGain();
    if (opts.shape === 'soft') {
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(opts.peak, at + dur * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    } else {
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(opts.peak, at + Math.min(0.006, dur * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.out);
    src.start(at, Math.max(0, offset), dur + 0.02);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  /** 一个带包络的振荡器音（可做频率滑移）—— 音高类音效的基本材料 */
  private tone(
    at: number,
    dur: number,
    opts: {
      type?: OscillatorType;
      from: number;
      to?: number;
      peak: number;
      /** 'ping' 快起快落 / 'swell' 温起温落 */
      shape?: 'ping' | 'swell';
    },
  ): void {
    const osc = this.ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(opts.from, at);
    if (opts.to !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), at + dur);
    }

    const gain = this.ctx.createGain();
    if (opts.shape === 'swell') {
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(opts.peak, at + dur * 0.15);
    } else {
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(opts.peak, at + 0.008);
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);

    osc.connect(gain);
    gain.connect(this.out);
    osc.start(at);
    osc.stop(at + dur + 0.02);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  /** ±ratio 的随机抖动（让重复音不呆板） */
  private jitter(base: number, ratio = 0.08): number {
    return base * (1 + (Math.random() * 2 - 1) * ratio);
  }

  // -------------------------------------------------------------------------
  // 各音效的配方
  // -------------------------------------------------------------------------

  private render(name: SynthSfx, at: number, v: number): void {
    switch (name) {
      // ---- 脚步：三种地形，质感靠滤波中心频率与时长区分 ----
      case 'step-grass':
        // 踩过草：中高频、极短，带一点「沙」
        this.burst(at, 0.07, { type: 'bandpass', freq: this.jitter(1100), q: 0.9, peak: 0.32 * v });
        break;
      case 'step-wood':
        // 屋里木地板：低频冲击 + 板子共振
        this.burst(at, 0.06, { type: 'bandpass', freq: this.jitter(420), q: 1.4, peak: 0.3 * v });
        this.tone(at, 0.05, { type: 'sine', from: this.jitter(150), to: 90, peak: 0.14 * v });
        break;
      case 'step-sand':
        // 河岸沙石：高频擦擦声，略长
        this.burst(at, 0.1, { type: 'highpass', freq: 1800, peak: 0.22 * v });
        break;

      // ---- 开门 / 关门 ----
      case 'door-open':
        // 木门吱呀：带通频率缓慢上扫，像铰链在转
        this.burst(at, 0.26, { type: 'bandpass', freq: 380, freqTo: 900, q: 5, peak: 0.26 * v, shape: 'soft' });
        this.burst(at + 0.24, 0.05, { type: 'lowpass', freq: 600, peak: 0.2 * v });
        break;
      case 'door-close':
        // 关门：一声闷响 + 木头碰击
        this.burst(at, 0.09, { type: 'lowpass', freq: 500, peak: 0.3 * v });
        this.tone(at, 0.13, { type: 'sine', from: 170, to: 70, peak: 0.26 * v });
        break;

      // ---- 割草：高频「唰」，比锄地清亮得多 ----
      case 'grass':
        this.burst(at, 0.13, { type: 'highpass', freq: 2400, peak: 0.3 * v });
        this.burst(at + 0.02, 0.09, { type: 'bandpass', freq: this.jitter(3600), q: 0.7, peak: 0.18 * v });
        break;

      // ---- 钓鱼 ----
      case 'cast':
        // 抛竿：鱼线甩出——带通向下扫（多普勒式），像线在空中划过
        this.burst(at, 0.3, { type: 'bandpass', freq: 2600, freqTo: 700, q: 2.5, peak: 0.26 * v, shape: 'soft' });
        break;
      case 'splash':
        // 入水：高频水花 + 一个向下滑的音（下沉感）
        this.burst(at, 0.2, { type: 'highpass', freq: 1200, peak: 0.3 * v, shape: 'soft' });
        this.tone(at, 0.18, { type: 'sine', from: 620, to: 180, peak: 0.16 * v });
        this.burst(at + 0.14, 0.18, { type: 'bandpass', freq: 900, q: 0.8, peak: 0.12 * v, shape: 'soft' });
        break;
      case 'bite':
        // 咬钩：两声清亮的提示音（这里允许「不写实」—— 它要让玩家立刻反应）
        this.tone(at, 0.09, { type: 'square', from: 880, peak: 0.11 * v });
        this.tone(at + 0.12, 0.14, { type: 'square', from: 1320, peak: 0.12 * v });
        break;
      case 'reel':
        // 收线：一串短咔哒（摇轮的棘轮声）
        for (let i = 0; i < 5; i += 1) {
          this.burst(at + i * 0.055, 0.022, {
            type: 'bandpass',
            freq: this.jitter(2200),
            q: 3,
            peak: 0.13 * v,
          });
        }
        break;

      // ---- mp3 音效的合成替身（单文件版用）----
      case 'till':
        // 锄地：松土的闷响 + 土块摩擦
        this.burst(at, 0.16, { type: 'lowpass', freq: 700, peak: 0.3 * v, shape: 'soft' });
        this.tone(at, 0.12, { type: 'sine', from: 130, to: 62, peak: 0.2 * v });
        break;
      case 'sow':
        // 播种：几粒种子落土的细碎声
        for (let i = 0; i < 3; i += 1) {
          this.burst(at + i * 0.045, 0.03, {
            type: 'bandpass',
            freq: this.jitter(2800),
            q: 2,
            peak: 0.14 * v,
          });
        }
        break;
      case 'water':
        // 浇水：中频水流，温起温落
        this.burst(at, 0.3, { type: 'bandpass', freq: 1500, freqTo: 900, q: 0.8, peak: 0.22 * v, shape: 'soft' });
        break;
      case 'harvest':
        // 收获：上行的两个音 —— 「有喜事」的通用语汇
        this.tone(at, 0.1, { type: 'triangle', from: 660, peak: 0.14 * v });
        this.tone(at + 0.09, 0.22, { type: 'triangle', from: 990, peak: 0.16 * v });
        break;
      case 'coin':
        // 铜钱：两声高频方波，短促清脆
        this.tone(at, 0.06, { type: 'square', from: 1180, peak: 0.1 * v });
        this.tone(at + 0.06, 0.14, { type: 'square', from: 1760, peak: 0.1 * v });
        break;
      case 'click':
        // 界面点击：极短的一下
        this.tone(at, 0.03, { type: 'square', from: 1500, peak: 0.09 * v });
        break;
      case 'denied':
        // 操作被拒：两声低沉下行短音，「这里还做不了」的否定感，短促不刺耳
        this.tone(at, 0.09, { type: 'square', from: 200, to: 150, peak: 0.08 * v });
        this.tone(at + 0.11, 0.12, { type: 'square', from: 150, to: 110, peak: 0.08 * v });
        break;
    }
  }
}
