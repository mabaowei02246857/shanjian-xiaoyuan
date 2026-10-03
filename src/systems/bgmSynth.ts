/**
 * 背景音乐合成器（需求 9）。
 *
 * 为什么自己合成而不是引入 mp3：
 *   1. **版权干净**：音符由代码实时生成，不存在授权问题，也不必随包分发音频；
 *   2. **贴合主题**：用五声音阶（宫商角徵羽）—— 这正是「二十四节气」这套
 *      本土化设定的听觉对应物；节气变了，调式、速度、音域跟着变；
 *   3. **体积为零**：单文件版要塞进 U 盘演示，几 MB 的循环音乐是纯负担；
 *   4. **单文件版唯一能响的背景声**（file:// 下 mp3 加载不到，合成不受影响）。
 *
 * ─── 为什么要用「前瞻调度」而不是逐拍 setTimeout ───────────────────────────
 * 第一版是「播一个音 → setTimeout(beat) → 再播下一个」。这有两个致命毛病：
 *   a) setTimeout 的精度只有几十毫秒量级，而且**主线程一忙就被推迟** ——
 *      游戏里每帧都在渲染，于是每拍的落点都在抖，听起来就是「不通畅」「卡顿」；
 *   b) 误差会**累积**：每次都用「现在 + beat」，几十拍之后整段节奏就散了。
 *
 * 正确做法是 Web Audio 的 lookahead scheduling（Chris Wilson 的经典方案）：
 * 用一个低频定时器（25ms）只做「检查」，真正发声的时间点交给 **audio clock**
 * 精确预约 —— `osc.start(when)` 里的 when 是音频时钟，不受主线程卡顿影响，
 * 于是节奏绝对稳。定时器只需要保证「提前 SCHEDULE_AHEAD 秒把音符排进队列」。
 *
 * ─── 怎么让它「连贯」而不是随机音符流 ──────────────────────────────────────
 * 纯随机游走听起来像练习曲，久了烦。这里加了三点音乐性：
 *   1. **乐句**：16 步（8 拍）一句，句末**收束到主音或五度**，于是每句都能
 *      「唱完」，而不是永远悬在半空；
 *   2. **低音进行**：每两拍一个，根音与五度交替 —— 有了 I–V 的呼吸感；
 *   3. **持续音铺底**（drone）：每句一个极轻的长音，把音与音之间的空隙填上，
 *      听感立刻从「一颗一颗的音」变成「一段音乐」。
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

/** 调度器轮询间隔（毫秒）。只负责「看一眼队列」，不承担发声时机 */
const LOOKAHEAD_MS = 25;
/** 提前排程的时间窗（秒）。比轮询间隔大一个数量级，主线程偶发卡顿也吃得下 */
const SCHEDULE_AHEAD = 0.2;
/** 每乐句的步数（八分音符步进）：8 拍 × 2 步 */
const STEPS_PER_PHRASE = 16;
/** 一步 = 半拍 */
const STEPS_PER_BEAT = 2;

/** 收束音候选（音阶级数）：0 = 宫（根音）、3 = 徵（五度）、6 = 高八度宫 */
const CADENCE_DEGREES = [0, 3, 6];

export class BgmSynth {
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** 当前正在演奏的乐句用的气质 */
  private mood: BgmMood | null = null;
  /** 换季时暂存的新气质，在**下一个乐句开头**才生效（避免半句换调，听着刺耳） */
  private pendingMood: BgmMood | null = null;
  /** 旋律游走的当前位置（音阶下标） */
  private cursor = 2;
  /** 下一个音符的 audio clock 时间（秒） */
  private nextTime = 0;
  /** 已排程的步数（全局递增，用来算乐句内位置） */
  private step = 0;
  /** 当前乐句的旋律：8 个音位，null = 休止 */
  private phrase: Array<number | null> = [];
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
    this.step = 0;
    // 从「当前时刻 + 60ms」起排 —— 留一点余量，避免第一个音落在过去
    this.nextTime = this.ctx.currentTime + 0.06;
    this.phrase = this.makePhrase(this.mood);
    this.tick();
  }

  /** 换季：记下来，等下一个乐句开头自然接上（不做淡入淡出，音量本来就低） */
  setSeason(seasonId: SeasonId): void {
    const next = BGM_BY_SEASON[seasonId];
    if (next) this.pendingMood = next;
  }

  stop(): void {
    this.playing = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  // -------------------------------------------------------------------------
  // 内部：前瞻调度
  // -------------------------------------------------------------------------

  /**
   * 调度循环：只在「需要」时排音符，排队的时间点由音频时钟决定。
   *
   * 注意这里用的是「排完再 setTimeout」而不是 setInterval —— 前者不会在
   * 上一轮还没跑完时重入，页面切走再回来也不会堆积一串回调。
   */
  private tick = (): void => {
    if (!this.playing || !this.mood) return;

    const now = this.ctx.currentTime;
    // 标签页切走、窗口最小化等情况会让 currentTime 远远跑在前面；
    // 此时若照常补排，会一次性灌进几百个音符（听觉上是「嗡」的一下）。
    // 直接重新对齐，代价只是丢掉这一小段。
    if (this.nextTime < now - 0.2) this.nextTime = now + 0.05;

    while (this.nextTime < now + SCHEDULE_AHEAD) {
      this.emitStep(this.step, this.nextTime);
      this.nextTime += this.mood.beat / STEPS_PER_BEAT;
      this.step += 1;
    }

    this.timer = setTimeout(this.tick, LOOKAHEAD_MS);
  };

  /** 排一步（半拍）的音：旋律 / 低音 / 铺底各看自己该不该在这个位置发声 */
  private emitStep(step: number, at: number): void {
    const inPhrase = step % STEPS_PER_PHRASE;

    // 乐句边界：可以换季、可以换新旋律。换季刻意放在这里 ——
    // 半句换调会让人听着「跑调」，而一句结束再换就自然得多
    if (inPhrase === 0) {
      if (this.pendingMood) {
        this.mood = this.pendingMood;
        this.pendingMood = null;
      }
      const opening = this.mood;
      if (opening) {
        this.phrase = this.makePhrase(opening);
        // 铺底长音：每句一个，音量极轻，只为把音符之间的空隙填上
        this.pad(opening.root / 2, at, opening.beat * STEPS_PER_PHRASE * 0.95);
      }
    }

    const m = this.mood;
    if (!m) return;

    // 旋律：一拍一个音（落在偶数步）
    if (inPhrase % STEPS_PER_BEAT === 0) {
      const level = this.phrase[inPhrase / STEPS_PER_BEAT];
      if (level !== null && level !== undefined) {
        const semi = PENTATONIC[Math.min(Math.max(level, 0), PENTATONIC.length - 1)];
        // 音长略长于一个音符间距（1.5 拍），让音与音相互搭上，而不是断成一截截
        //
        // 用 sine 而不是 triangle（2026-10-03）：triangle 的奇次谐波在基频附近
        // 就有明显存在感，而这条是**全场最响、出现最频繁**的音（peak 0.15），
        // 「背景音乐难听」主要就是它。sine 纯净、柔和，旋律线条仍然清楚。
        this.note(m.root * 2 ** (semi / 12), at, m.beat * 1.5, 0.115, 'sine');
      }
    }

    // 低音进行：每两拍一个，根音与五度交替 → I–V 的呼吸感
    if (inPhrase % (STEPS_PER_BEAT * 2) === 0) {
      const beatIndex = inPhrase / (STEPS_PER_BEAT * 2);
      const isTonic = beatIndex % 2 === 0;
      const freq = isTonic ? m.root / 2 : (m.root / 2) * 2 ** (7 / 12);
      this.note(freq, at, m.beat * 2.6, isTonic ? 0.1 : 0.075, 'sine');
    }
  }

  /**
   * 生成一个乐句的旋律（8 个音位，一拍一个；null = 休止）。
   *
   * 规则简单但成句：前 6 个音在音阶上邻近游走（避免跳进带来的突兀），
   * 第 7 个是朝收束方向的经过音，第 8 个**落到主音或五度** ——
   * 于是每一句都有始有终，听感上「唱得完」，而不是一串悬浮的音。
   */
  private makePhrase(mood: BgmMood): Array<number | null> {
    const out: Array<number | null> = [];
    const hi = Math.min(Math.max(mood.span, 2), PENTATONIC.length - 1);
    let cur = Math.min(Math.max(this.cursor, 0), hi);

    // 前 6 个音：邻近游走，偶尔留白（留白让旋律有呼吸）
    for (let i = 0; i < 6; i += 1) {
      if (i > 0 && Math.random() < 0.14) {
        out.push(null);
        continue;
      }
      cur = this.walkFrom(cur, hi);
      out.push(cur);
    }

    // 收束音：挑一个离当前最近的「主音 / 五度 / 高八度主音」
    let cadence = CADENCE_DEGREES[0];
    for (const c of CADENCE_DEGREES) {
      const cc = Math.min(c, hi);
      if (Math.abs(cc - cur) < Math.abs(cadence - cur)) cadence = cc;
    }
    // 第 7 音：朝收束音走一格（经过音），让落点不突兀
    const approach = cur + Math.sign(cadence - cur) || cur;
    out.push(Math.min(Math.max(approach, 0), hi));
    out.push(cadence);

    this.cursor = cadence;
    return out;
  }

  /** 音阶上的邻近游走：每次移动 -2..+2 步，并夹在范围内 */
  private walkFrom(from: number, hi: number): number {
    const step = Math.floor(Math.random() * 5) - 2;
    const next = from + step;
    if (next < 0) return Math.min(1, hi);
    if (next > hi) return Math.max(hi - 1, 0);
    return next;
  }

  /**
   * 合成一个音：振荡器 → 低通 → 指数衰减包络 → 音乐总线。
   *
   * `at` 是 **audio clock 时间**（由调度器提前给出），不是「现在」——
   * 这正是节奏能稳的原因：发声时机由音频线程保证，主线程只负责预约。
   */
  private note(
    freq: number,
    at: number,
    duration: number,
    peak: number,
    // 默认 sine：triangle 的谐波在这个音区太扎耳（见上方旋律处的注释）。
    // 要更「亮」的效果请显式传参，别改默认值 —— 默认值是「柔和」。
    type: OscillatorType = 'sine',
  ): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    /**
     * 1800 → 1400 Hz（2026-10-03，配合 sine 一起把亮度压下去）。
     * 旋律音高随调式浮动，五声音阶在较高把位时基频本身就有 400~500 Hz，
     * 截止留 1400 既保住旋律线条，又削掉 sine 之外的残余谐波。
     */
    filter.frequency.value = 1400;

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

  /**
   * 铺底持续音：正弦长音，带很长的起落，几乎察觉不到「开始/结束」。
   * 它的作用不是被听见，而是把旋律的空隙填住 —— 音乐因此「连」起来。
   */
  private pad(freq: number, at: number, duration: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;

    const gain = this.ctx.createGain();
    const attack = Math.min(0.8, duration * 0.3);
    const release = Math.min(1.2, duration * 0.4);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(0.045, at + attack);
    gain.gain.setValueAtTime(0.045, at + Math.max(attack, duration - release));
    gain.gain.linearRampToValueAtTime(0.0001, at + duration);

    osc.connect(gain);
    gain.connect(this.out);
    osc.start(at);
    osc.stop(at + duration + 0.05);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }
}
