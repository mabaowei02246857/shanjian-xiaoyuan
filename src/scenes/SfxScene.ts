import Phaser from 'phaser';

import { bus } from '../bus';
import { AMBIENT_BY_SEASON, AUDIO_BASE, SFX } from '../data/sfx';
import { audio, time } from '../context';
import { BgmSynth } from '../systems/bgmSynth';

/**
 * 音效系统 —— H2「多通道反馈」的音效通道，与任务 3.2 的环境声。
 *
 * 放在场景层（依赖 Phaser 的 sound），但与视觉一样**只订阅事件、
 * 不持有玩法状态**：事件总线里播了什么信号，这里就放什么音，
 * 玩法代码一行都不用改（约束三的延伸）。
 *
 * 两个绕不开的现实问题，这里都做了处理：
 *   1. **浏览器自动播放限制**：页面加载时 audio 是锁着的，首次用户手势后
 *      才解锁。所以这里监听第一次 pointerdown，解锁后立即恢复环境声。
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

  constructor() {
    super('SfxScene');
  }

  preload(): void {
    // 预加载全部音频，否则 this.sound.play('audio/xxx') 会因缓存里没有 key 而报错。
    // public/ 下的文件构建后原样进产物根目录，这里相对引用即可。
    const files = new Set<string>();
    for (const m of Object.values(SFX)) files.add(`${AUDIO_BASE}/${m.file}`);
    for (const m of Object.values(AMBIENT_BY_SEASON)) files.add(`${AUDIO_BASE}/${m.file}`);
    for (const f of files) this.load.audio(f, `${f}.mp3`);
  }

  /**
   * 统一的「放一个音」入口：先检查缓存，再用 try/catch 兜住。
   *
   * 为什么必须有这一层：**单文件版（file:// 双击打开）不内联音频文件**，
   * preload 加载不到 → 缓存里没有这些 key → 直接 sound.play 会抛
   * 「Audio key not found in cache」，异常从事件回调里冒出去，
   * 结果就是**整个场景停摆、任何按键没反应，只能刷新**。
   * 游戏里「没声音」是很小的损失，「玩不了」是致命的 —— 宁可静音。
   */
  private playFile(file: string, volume: number): void {
    const key = `${AUDIO_BASE}/${file}`;
    try {
      if (!this.cache.audio.exists(key)) return;
      this.sound.play(key, { volume });
    } catch {
      // 音频不可用不该影响游戏本身
    }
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

    // 操作反馈音：事件 → 音效（映射表见 data/sfx.ts）
    for (const [event, mapping] of Object.entries(SFX)) {
      this.unsubscribers.push(
        bus.on(event as never, () => {
          if (!this.unlocked) return;
          // 音效音量随设置面板实时变化（需求 9）
          this.playFile(mapping.file, mapping.volume * audio.effective('sfx'));
        }),
      );
    }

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

  /** 解锁后启动环境声与背景音乐 */
  private startAudio(): void {
    this.setAmbient(time.currentSeasonIndex);
    this.startBgm();
  }

  /**
   * 启动程序化 BGM。
   *
   * 需要一个 AudioContext 与一条音乐总线：前者从 Phaser 的 WebAudio 管理器取
   * （它已经处理了浏览器对 AudioContext 的手势限制），后者是一个 GainNode，
   * 音量设置改它的增益即可整体调节，不必去追每一个正在发声的振荡器。
   */
  private startBgm(): void {
    if (this.bgm) return;
    const manager = this.sound as Phaser.Sound.WebAudioSoundManager;
    const ctx = manager.context;
    if (!ctx) return; // 极端情况下回落到 HTML5 Audio，此时没有合成能力，安静运行

    const bus2 = ctx.createGain();
    bus2.gain.value = audio.effective('music');
    bus2.connect(ctx.destination);

    this.musicBus = bus2;
    this.bgm = new BgmSynth(ctx, bus2);
    this.bgm.start(time.currentSeason.id);
  }

  /** 把设置里的音量套到环境声与音乐上（音效是每次播放时取值，无需这里处理） */
  private applyVolumes(): void {
    if (this.musicBus) {
      const next = audio.effective('music');
      // 用短斜坡而不是直接赋值：避免调音量时出现「咔」的爆音
      const now = this.musicBus.context.currentTime;
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(next, now, 0.05);
    }

    if (this.ambient) {
      const seasonId = time.currentSeason.id;
      const mapping = AMBIENT_BY_SEASON[seasonId];
      const base = mapping ? mapping.volume : 0.12;
      (this.ambient as Phaser.Sound.WebAudioSound).setVolume(base * audio.effective('ambient'));
    }
  }

}
