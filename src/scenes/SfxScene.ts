import Phaser from 'phaser';

import { bus } from '../bus';
import {
  AMBIENT_BY_SEASON,
  AUDIO_BASE,
  DOOR_FILES,
  FISHING_FILES,
  GRASS_FILES,
  SFX,
  STEP_FILES,
} from '../data/sfx';
import type { SynthSfx } from '../data/sfx';
import { audio, time } from '../context';
import { BgmSynth } from '../systems/bgmSynth';
import { SfxSynth } from '../systems/sfxSynth';

/**
 * 音效系统 —— H2「多通道反馈」的音效通道，与任务 3.2 的环境声。
 *
 * 放在场景层（依赖 Phaser 的 sound），但与视觉一样**只订阅事件、
 * 不持有玩法状态**：事件总线里播了什么信号，这里就放什么音，
 * 玩法代码一行都不用改（约束三的延伸）。
 *
 * ─── 三条声道 ─────────────────────────────────────────────────────────────
 *   背景音乐：代码合成（BgmSynth），走 musicBus
 *   环境声　：mp3 循环（随节气换），走 Phaser sound 实例
 *   动作音效：**mp3 优先、合成回落**，走 sfxBus / Phaser sound
 *
 * 动作音效为什么要「合成回落」：单文件版（file:// 双击打开）加载不到
 * public 下的音频文件，所有 mp3 音效都是哑的。合成音由代码生成，
 * 任何环境都能响 —— 玩家至少能听见自己踩了一步、割了一丛草。
 *
 * 两个绕不开的现实问题，这里都做了处理：
 *   1. **浏览器自动播放限制**：页面加载时 audio 是锁着的，首次用户手势后
 *      才解锁。所以这里监听第一次 pointerdown，解锁后立即恢复环境声与 BGM。
 *   2. **环境声随节气换**：换季（time:changed 且 seasonIndex 变了）就
 *      停掉旧的、放新的，音量做 0.5s 淡入避免「啪」地一声。
 */

export class SfxScene extends Phaser.Scene {
  /** 当前环境声实例 */
  private ambient: Phaser.Sound.BaseSound | null = null;
  /** 当前环境声对应的节气 */
  private ambientSeason = -1;
  private unlocked = false;
  private unsubscribers: Array<() => void> = [];
  /** 程序化背景音乐（需求 9）。首次手势解锁后启动 */
  private bgm: BgmSynth | null = null;
  /** 音乐总线：所有合成音符都经它输出，音量设置直接改它的增益 */
  private musicBus: GainNode | null = null;
  /** 程序化音效合成器：新动作音的主体，也是 mp3 缺失时的回退 */
  private synth: SfxSynth | null = null;
  /** 音效总线：合成音效都经它输出，音量设置改它的增益即可整体调节 */
  private sfxBus: GainNode | null = null;
  /**
   * 最近播放过的音效（保留 40 条）。
   *
   * 存在的理由：**声音在无头环境里没法「听」**，端到端测试能验证的只有
   * 「播放链路真的被走到了」。没有这道留痕，音效相关的改动就只能靠人耳验收。
   */
  private playedLog: string[] = [];
  /** 各组变体的轮换游标（如 'step:grass' → 下一个该播第几个） */
  private variantCursor = new Map<string, number>();
  /** 声明需要的全部音频 key（preload 时算好，create 时用来核对是否都加载成功） */
  private expectedKeys: string[] = [];

  constructor() {
    super('SfxScene');
  }

  preload(): void {
    // 预加载全部音频，否则 this.sound.play('audio/xxx') 会因缓存里没有 key 而报错。
    // 清单的唯一出处是 data/sfx.ts —— 那里少写一个文件名，这里就会漏加载，
    // 表现为该动作静音（单文件版更是整片哑掉）。
    const keys = new Set<string>();
    const add = (name: string): void => {
      keys.add(`${AUDIO_BASE}/${name}`);
    };
    for (const m of Object.values(SFX)) {
      add(m.file);
      for (const v of m.variants ?? []) add(v);
    }
    for (const m of Object.values(AMBIENT_BY_SEASON)) add(m.file);
    for (const group of Object.values(STEP_FILES)) for (const f of group) add(f);
    for (const group of Object.values(DOOR_FILES)) for (const f of group) add(f);
    for (const f of GRASS_FILES) add(f);
    for (const group of Object.values(FISHING_FILES)) for (const f of group) add(f);
    for (const key of keys) this.load.audio(key, `${key}.mp3`);
    this.expectedKeys = [...keys];
  }

  create(): void {
    // 首次手势解锁音频，然后补上环境声（见类注释第 1 点）
    const unlock = () => {
      if (this.unlocked) return;
      this.unlocked = true;
      if (this.sound.locked) {
        this.sound.once(Phaser.Sound.Events.UNLOCKED, () => this.startAudio());
      } else {
        this.startAudio();
      }
    };
    this.input.on('pointerdown', unlock);

    // 静态映射：一个事件对应一个固定的音（映射表见 data/sfx.ts）
    for (const [event, mapping] of Object.entries(SFX)) {
      this.unsubscribers.push(
        bus.on(event as never, () => {
          if (!this.unlocked) return;
          this.playOne(mapping.file, mapping.synth ?? null, mapping.volume);
        }),
      );
    }

    this.bindDynamicSfx();

    // 两个测试探针。
    // 留痕：供端到端脚本断言「这个动作发出了声音」（无头环境听不到声，只能验证链路）。
    // 缺失清单：**声明了却没加载到**的文件名 —— 这正是「单文件版整片静音」那次
    // 事故的形态，当时只能靠人工发现。现在 localhost 下跑一次 smoke 就知道有没有漏。
    const g = globalThis as unknown as Record<string, unknown>;
    g.__SFX_LOG__ = this.playedLog;
    g.__SFX_MISSING__ = this.expectedKeys.filter((k) => !this.cache.audio.exists(k));

    // 换季换环境声，顺带换背景音乐的调式
    this.unsubscribers.push(
      bus.on('time:changed', (p) => {
        if (p.seasonIndex !== this.ambientSeason) this.setAmbient(p.seasonIndex);
        this.bgm?.setSeason(time.currentSeason.id);
      }),
    );

    // 音量设置变更 → 立即作用于三条通道（需求 9）
    this.unsubscribers.push(
      bus.on('audio:volumeChanged', () => this.applyVolumes()),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
    });
  }

  /**
   * 需要看 payload 才能决定放什么音的事件。
   *
   * 为什么不能塞进 SFX 那张静态表：同一步走在草地和木地板上该是两个音，
   * 割草与搬石头该是两个音，抛竿的响度该跟着蓄力力度走 —— 这些都得看
   * 事件的附加数据，一个事件名对不上一个固定音。
   */
  private bindDynamicSfx(): void {
    const push = (off: () => void): void => {
      this.unsubscribers.push(off);
    };

    // 脚步：按所在区域换质感。音量压得很低（0.28）—— 它一秒可能响好几次，
    // 稍微大一点就变成噪音，而脚步的作用只是「让移动有触感」。
    push(
      bus.on('player:stepped', (p) => {
        if (!this.unlocked) return;
        const fallback: SynthSfx =
          p.surface === 'wood' ? 'step-wood' : p.surface === 'sand' ? 'step-sand' : 'step-grass';
        this.playList(`step:${p.surface}`, STEP_FILES[p.surface], fallback, 0.32);
      }),
    );

    // 门 / 路牌：进门是推开门的吱呀，出门是把门带上的闷响 ——
    // 两个音不同，玩家不用看画面就知道自己进还是出
    push(
      bus.on('door:used', (p) => {
        if (!this.unlocked) return;
        this.playList(
          `door:${p.kind}`,
          DOOR_FILES[p.kind],
          p.kind === 'enter' ? 'door-open' : 'door-close',
          0.55,
        );
      }),
    );

    // 清杂物：杂草是高频「唰」（割），石块与枯枝是锄头的闷响
    push(
      bus.on('debris:cleared', (p) => {
        if (!this.unlocked) return;
        if (p.kind === 'weed') this.playList('grass', GRASS_FILES, 'grass', 0.5);
        else this.playOne('till', 'till', 0.35);
      }),
    );

    // 钓鱼四声：抛竿（响度随力度）→ 入水 → 咬钩 → 收线
    push(
      bus.on('fishing:cast', (p) => {
        if (!this.unlocked) return;
        this.playList('fishing:cast', FISHING_FILES.cast, 'cast', 0.36 + p.power * 0.24);
      }),
    );
    push(
      bus.on('fishing:splash', (p) => {
        if (!this.unlocked) return;
        this.playList('fishing:splash', FISHING_FILES.splash, 'splash', 0.34 + p.power * 0.24);
      }),
    );
    push(
      bus.on('fishing:bite', () => {
        if (!this.unlocked) return;
        // 咬钩音刻意响一点：它是「该动手了」的信号，压不住会被忽略
        this.playList('fishing:bite', FISHING_FILES.bite, 'bite', 0.6);
      }),
    );
    push(
      bus.on('fishing:reel', () => {
        if (!this.unlocked) return;
        this.playList('fishing:reel', FISHING_FILES.reel, 'reel', 0.45);
      }),
    );
  }

  /** 留痕（每播一个音记一条，超出就丢最旧的） */
  private logPlay(name: string): void {
    this.playedLog.push(name);
    if (this.playedLog.length > 40) this.playedLog.shift();
  }

  /**
   * 播一个合成音并留痕。
   * 单独一个入口是因为「合成器还没建起来」时不该留痕 —— 没响就是没响。
   */
  private playSynth(name: SynthSfx, volume: number): void {
    if (!this.synth) return;
    this.synth.play(name, volume);
    this.logPlay(`synth:${name}`);
  }

  /** 从一组变体里挑下一个（轮换游标按 cursorKey 分别记） */
  private nextVariant(cursorKey: string, files: readonly string[]): string {
    const i = (this.variantCursor.get(cursorKey) ?? 0) % files.length;
    this.variantCursor.set(cursorKey, i + 1);
    return files[i];
  }

  /**
   * 播一组变体里的下一个：**优先 mp3，不可用时回落到合成音**。
   *
   * 变体用「按组轮询」而不是每次随机 —— 随机有可能连抽同一个，
   * 而轮询保证相邻两次一定不同。这恰恰是脚步不显机械的关键。
   */
  private playList(
    cursorKey: string,
    files: readonly string[],
    synth: SynthSfx | null,
    volume: number,
  ): void {
    const usable = files.filter((f) => this.cache.audio.exists(`${AUDIO_BASE}/${f}`));
    if (usable.length > 0) {
      const next = this.nextVariant(cursorKey, usable);
      try {
        this.sound.play(`${AUDIO_BASE}/${next}`, { volume: volume * audio.effective('sfx') });
        this.logPlay(next);
        return;
      } catch {
        // 播放失败就当没有这些文件，走合成回落
      }
    }
    if (synth) this.playSynth(synth, volume);
  }

  /**
   * 播一个音效：**优先 mp3（音质好），不可用时回落到合成音**。
   *
   * 合成音的音量走 sfxBus（它的增益里已经含了通道音量），
   * 所以这里传给 play 的是映射表原始音量；mp3 走 Phaser 的 volume 参数，
   * 需要自己乘上通道音量。两条路径最终响度一致。
   */
  private playOne(file: string | null, synth: SynthSfx | null, volume: number): void {
    const key = file ? `${AUDIO_BASE}/${file}` : null;
    if (key && this.cache.audio.exists(key)) {
      try {
        this.sound.play(key, { volume: volume * audio.effective('sfx') });
        this.logPlay(key);
        return;
      } catch {
        // 播放失败就当没有这个文件，走合成回落
      }
    }
    if (synth) this.playSynth(synth, volume);
  }

  private setAmbient(seasonIndex: number): void {
    this.ambientSeason = seasonIndex;
    if (!this.unlocked) return;

    // 停掉旧的
    if (this.ambient) {
      this.ambient.stop();
      this.ambient = null;
    }

    const seasonId = time.currentSeason.id;
    const mapping = AMBIENT_BY_SEASON[seasonId];
    if (!mapping) return;

    // 环境声同样先检查缓存：单文件版里没有它，直接 add/play 会抛异常
    if (!this.cache.audio.exists(`${AUDIO_BASE}/${mapping.file}`)) return;
    this.ambient = this.sound.add(`${AUDIO_BASE}/${mapping.file}`, {
      loop: true,
      volume: 0,
    });
    this.ambient.play();
    // 淡入 0.5s 到目标音量（已乘上设置里的环境声 × 总音量），
    // 避免换季时环境声「啪」地出现
    this.tweens.add({
      targets: this.ambient,
      volume: mapping.volume * audio.effective('ambient'),
      duration: 500,
    });
  }

  /** 解锁后启动环境声、音效合成器与背景音乐 */
  private startAudio(): void {
    this.setAmbient(time.currentSeasonIndex);
    this.startSfxSynth();
    this.startBgm();
  }

  /** 从 Phaser 的 WebAudio 管理器取 AudioContext（它已处理手势限制） */
  private webAudioContext(): AudioContext | null {
    const manager = this.sound as Phaser.Sound.WebAudioSoundManager;
    return manager.context ?? null;
  }

  /**
   * 启动音效合成器。
   *
   * 与 BGM 一样需要一条总线：所有合成音效都汇到 sfxBus，音量设置改它一个
   * 增益就能整体调节，不必去追每一个正在发声的振荡器。
   */
  private startSfxSynth(): void {
    if (this.synth) return;
    const ctx = this.webAudioContext();
    if (!ctx) return; // 回落到 HTML5 Audio 时没有合成能力，安静运行

    const bus2 = ctx.createGain();
    bus2.gain.value = audio.effective('sfx');
    bus2.connect(ctx.destination);

    this.sfxBus = bus2;
    this.synth = new SfxSynth(ctx, bus2);
  }

  /** 启动程序化 BGM（音量与换季处理见 BgmSynth 的类注释） */
  private startBgm(): void {
    if (this.bgm) return;
    const ctx = this.webAudioContext();
    if (!ctx) return;

    const bus2 = ctx.createGain();
    bus2.gain.value = audio.effective('music');
    bus2.connect(ctx.destination);

    this.musicBus = bus2;
    this.bgm = new BgmSynth(ctx, bus2);
    this.bgm.start(time.currentSeason.id);
  }

  /** 把设置里的音量套到环境声、合成音效与音乐上（mp3 音效是每次播放时取值） */
  private applyVolumes(): void {
    // 音乐总线
    if (this.musicBus) this.rampGain(this.musicBus, audio.effective('music'));
    // 音效总线（合成音效）
    if (this.sfxBus) this.rampGain(this.sfxBus, audio.effective('sfx'));

    if (this.ambient) {
      const seasonId = time.currentSeason.id;
      const mapping = AMBIENT_BY_SEASON[seasonId];
      const base = mapping ? mapping.volume : 0.12;
      (this.ambient as Phaser.Sound.WebAudioSound).setVolume(base * audio.effective('ambient'));
    }
  }

  /** 用短斜坡而不是直接赋值：避免调音量时出现「咔」的爆音 */
  private rampGain(node: GainNode, value: number): void {
    const now = node.context.currentTime;
    node.gain.cancelScheduledValues(now);
    node.gain.setTargetAtTime(value, now, 0.05);
  }
}
