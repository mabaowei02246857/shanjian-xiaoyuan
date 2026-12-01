import Phaser from 'phaser';

import { bus } from '../bus';
import {
  AMBIENT_BY_SEASON,
  AUDIO_BASE,
  DOOR_FILES,
  FISHING_FILES,
  GRASS_FILES,
  NORMALIZE,
  SFX,
  SOFTEN_HZ,
  STEP_FILES,
} from '../data/sfx';
import type { SynthSfx } from '../data/sfx';
import { audio, time, weather } from '../context';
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
  /** 全局低通节点（null = 浏览器不支持或回落到 HTML5 Audio，此时直连 destination） */
  private softenNode: BiquadFilterNode | null = null;
  /** 哪些音源已确认接到低通上（在连接处打标记，供 debugAudioChain 如实汇报） */
  private wired = { master: false, synth: false, music: false };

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
    /**
     * 全局低通在**这里**装，而不是等音频解锁（2026-10-03 修正）。
     *
     * 最初挂在 startAudio() 里（想等 Phaser 确定用 WebAudio 还是回落 HTML5），
     * 结果 e2e 断言「低通已装上」拿到 null —— 因为 startAudio 只在**用户首次
     * 点击**后才跑，而无人值守的自动化里没有那一下点击。
     *
     * 解锁管的是「浏览器允不允许出声」，**与能不能建节点无关**；
     * Phaser 用哪种 SoundManager 在 create 时就已定型。所以该装就装。
     */
    this.installSofteningFilter();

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
    /**
     * 键盘也要能解锁（2026-10-03）。
     *
     * 只绑 pointerdown 的话，「只用键盘、从没点过鼠标」的玩家永远听不到
     * 环境声与背景音乐 —— 而这个游戏是**键盘优先**的（ WASD/数字键/E/H/C ），
     * 这种玩法路径不该被静音。浏览器的自动播放策略认「用户手势」，
     * 按键同样算，所以这里等价于把「键盘玩家」也纳入解锁。
     */
    this.input.keyboard?.on('keydown', unlock);

    // 静态映射：一个事件对应一个固定的音（映射表见 data/sfx.ts）
    for (const [event, mapping] of Object.entries(SFX)) {
      this.unsubscribers.push(
        bus.on(event as never, () => {
          if (!this.unlocked) return;
          // 配了变体的（如浇水水花）按组轮换，避免同一采样反复播出复读感
          if (mapping.variants && mapping.variants.length > 0) {
            this.playList(`sfx:${event}`, mapping.variants, mapping.synth ?? null, mapping.volume);
          } else {
            this.playOne(mapping.file, mapping.synth ?? null, mapping.volume);
          }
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
      // 天气变化（B1）：雨天覆盖为雨声，其余日子回到节气环境声
      bus.on('weather:changed', () => this.setAmbient(time.currentSeasonIndex)),
    );

    // 音量设置变更 → 立即作用于三条通道（需求 9）
    this.unsubscribers.push(
      bus.on('audio:volumeChanged', () => this.applyVolumes()),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
      // 退回标题 / 停场景时停掉循环环境声与 BGM 调度 —— 否则场景虽停，
      // 正在循环的环境声和已排进音频时钟的 BGM 会继续响在标题页底下。
      if (this.ambient) {
        this.ambient.stop();
        this.ambient = null;
      }
      this.bgm?.stop();
      // 场景实例会被 Phaser 复用，音源 / 合成器 / 总线引用一并置空，下次 create 走
      // startAudio 重建；否则 startBgm / startSfxSynth 的幂等判断命中旧引用，新场景接不上声音。
      this.bgm = null;
      this.synth = null;
      this.musicBus?.disconnect();
      this.sfxBus?.disconnect();
      this.musicBus = null;
      this.sfxBus = null;
      this.unlocked = false;
      this.ambientSeason = -1;
      this.variantCursor.clear();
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

    // 操作被拒（没锄就播种、给没种的浇水、对枯地乱点等）：两声低沉下行短音，
    // 让玩家不靠看画面也知道「这一下没生效」。纯合成，无 mp3 也能响。
    push(
      bus.on('plot:actionRejected', () => {
        if (!this.unlocked) return;
        this.playSynth('denied', 0.5);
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
        this.sound.play(`${AUDIO_BASE}/${next}`, {
          volume: this.clampGain(volume * this.normalize(next) * audio.effective('sfx')),
        });
        this.logPlay(next);
        return;
      } catch {
        // 播放失败就当没有这些文件，走合成回落
      }
    }
    if (synth) this.playSynth(synth, volume);
  }

  /**
   * 响度归一化系数（2026-10-03）。
   *
   * 素材响度差了两个数量级（门关 0.244 vs 雨声 0.0068 RMS），
   * 不乘系数就会「换个节气声音消失、关门永远最刺耳」。表与依据见 data/sfx.ts。
   */
  private normalize(file: string): number {
    return NORMALIZE[file] ?? 1;
  }

  /**
   * 操作音最终增益封顶到 1。
   *
   * 归一化系数按「把原始 RMS 拉到目标电平」算，个别极轻素材（浇水 7.0、雨声 6.0）
   * 系数偏大，再叠映射表音量与通道音量后乘积可能超过 1 —— WebAudio 增益 >1 不会
   * 变响，只会把波形削成方波，听感就是杂音/刺耳。这里统一夹到 1。
   */
  private clampGain(v: number): number {
    return Math.min(1, Math.max(0, v));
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
        this.sound.play(key, {
          volume: this.clampGain(volume * (file ? this.normalize(file) : 1) * audio.effective('sfx')),
        });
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

    // 雨天（B1）覆盖为雨声；非雨天回到节气环境声。雨声文件已在缓存名单内，存在性检查照常。
    const seasonId = time.currentSeason.id;
    const mapping = weather.isRainy
      ? { file: 'rain' as const, volume: 0.12, loop: true }
      : AMBIENT_BY_SEASON[seasonId];
    if (!mapping) return;

    // 环境声同样先检查缓存：单文件版里没有它，直接 add/play 会抛异常
    if (!this.cache.audio.exists(`${AUDIO_BASE}/${mapping.file}`)) return;
    this.ambient = this.sound.add(`${AUDIO_BASE}/${mapping.file}`, {
      loop: true,
      volume: 0,
    });
    this.ambient.play();
    // 淡入 0.5s 到目标音量（已乘上归一化系数、环境声 × 总音量），
    // 避免换季时环境声「啪」地出现
    this.tweens.add({
      targets: this.ambient,
      volume: mapping.volume * this.normalize(mapping.file) * audio.effective('ambient'),
      duration: 500,
    });
  }

  /** 解锁后启动环境声、音效合成器与背景音乐 */
  private startAudio(): void {
    // 低通已在 create 里装好；这里只补音源。
    // 顺序很要紧：必须先有低通，后面 startSfxSynth / startBgm 的
    // `connect(this.audioOut(ctx))` 才会接到它上面而不是直连 destination。
    this.installSofteningFilter();
    this.setAmbient(time.currentSeasonIndex);
    this.startSfxSynth();
    this.startBgm();
  }

  /**
   * 全局低通（2026-10-03）：所有音源汇到 destination 之前的一道柔和环节。
   *
   * ## 为什么要装在 destination 之前，而不是只插在 Phaser 的 master 后面
   *
   * 本项目有**三条**独立的音源链路，它们各自直连 destination：
   *   1. mp3 音效 —— Phaser 自己管（masterVolumeNode → destination）
   *   2. 合成音效 —— startSfxSynth 建的 sfxBus → destination
   *   3. 背景音乐 —— startBgm 建的 bgmBus → destination
   * 只在 master 后面插 filter 只能盖住第 1 条，另外两条照样刺耳。
   * 所以做法是：**先建 filter 并接上 destination，再把三条链全部改接到 filter**。
   *
   * ## 为什么一刀切而不是逐音处理
   *
   * 刺耳的根因是**素材本身的高频**（硬币 1.049、草地脚步 0.954 明亮度），
   * 一刀低通正好对症；实测本来就很闷的音（click 0.052、door-close 0.004）
   * 在 7 kHz 下几乎不受影响。逐音各自处理要接管整条 decode 链路，收益却差不多。
   */
  private installSofteningFilter(): void {
    // 幂等：create 与 startAudio 都会调，重复建节点会多出一条并行的音频链
    if (this.softenNode) return;
    const ctx = this.webAudioContext();
    if (!ctx) return; // 回落到 HTML5 Audio 时没有节点可插，安静运行
    try {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = SOFTEN_HZ;
      // Q 取最小：纯低通滤波，不要它把某个频段「峰化」回来（那反而更刺耳）
      filter.Q.value = 0.0001;
      filter.connect(ctx.destination);
      this.softenNode = filter;

      // Phaser 的 master 原来直连 destination，摘下来改接到 filter
      const master = (this.sound as Phaser.Sound.WebAudioSoundManager).masterVolumeNode;
      if (master) {
        try {
          master.disconnect();
        } catch {
          // 尚未连过 destination 时会抛，忽略即可
        }
        master.connect(filter);
        this.wired.master = true;
      }
    } catch {
      // 浏览器不支持 BiquadFilter 时保持原样直连（宁可响一点，不要没声音）
      this.softenNode = null;
    }
  }

  /**
   * 测试专用：音频链路的实际状态。
   *
   * 「更柔和」是听感，无头环境验不了；但**链路**能验：低通装上没有、
   * 三条音源有没有都汇到它上面、响度归一化的系数是多少。
   *
   * ⚠️ 连接关系是**在连接处记录的标记**，不是事后反查 ——
   * Web Audio 没有「某节点的输出连到了谁」的 API，用 `numberOfInputs`
   * 那种全局量去推断会得到假阳性。
   */
  debugAudioChain(): {
    softenHz: number | null;
    masterIntoFilter: boolean;
    synthBusIntoFilter: boolean;
    musicBusIntoFilter: boolean;
    samples: Record<string, number>;
  } {
    return {
      softenHz: this.softenNode ? this.softenNode.frequency.value : null,
      masterIntoFilter: this.wired.master,
      synthBusIntoFilter: this.wired.synth,
      musicBusIntoFilter: this.wired.music,
      // 归一化系数抽样：这几个是「最响」与「最轻」的两端，最能说明有没有在起作用
      samples: {
        'door-close': this.normalize('door-close'),
        rain: this.normalize('rain'),
        coin: this.normalize('coin'),
        step_grass: this.normalize('step-grass'),
      },
    };
  }

  /** 音源该接到哪里：有低通就接低通，没有就直连 destination */
  private audioOut(ctx: AudioContext): AudioNode {
    return this.softenNode ?? ctx.destination;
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
    bus2.connect(this.audioOut(ctx));
    if (this.softenNode) this.wired.synth = true;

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
    bus2.connect(this.audioOut(ctx));
    if (this.softenNode) this.wired.music = true;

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
      // 归一化系数也要跟着音量设置走，否则改完音量环境声又变回「轻到听不见」
      const base = mapping ? mapping.volume * this.normalize(mapping.file) : 0.12;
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
