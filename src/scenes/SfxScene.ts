import Phaser from 'phaser';

import { bus } from '../bus';
import { AMBIENT_BY_SEASON, AUDIO_BASE, SFX } from '../data/sfx';
import { time } from '../context';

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

  create(): void {
    // 首次手势解锁音频，然后补上环境声（见类注释第 1 点）
    const unlock = () => {
      if (this.unlocked) return;
      this.unlocked = true;
      if (this.sound.locked) {
        this.sound.once(Phaser.Sound.Events.UNLOCKED, () => this.syncAmbient());
      } else {
        this.syncAmbient();
      }
    };
    this.input.on('pointerdown', unlock);

    // 操作反馈音：事件 → 音效（映射表见 data/sfx.ts）
    for (const [event, mapping] of Object.entries(SFX)) {
      this.unsubscribers.push(
        bus.on(event as never, () => {
          if (!this.unlocked) return;
          this.sound.play(`${AUDIO_BASE}/${mapping.file}`, { volume: mapping.volume });
        }),
      );
    }

    // 换季换环境声
    this.unsubscribers.push(
      bus.on('time:changed', (p) => {
        if (p.seasonIndex !== this.ambientSeason) this.setAmbient(p.seasonIndex);
      }),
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

    this.ambient = this.sound.add(`${AUDIO_BASE}/${mapping.file}`, {
      loop: true,
      volume: 0,
    });
    this.ambient.play();
    // 淡入 0.5s 到目标音量，避免换季时环境声「啪」地出现
    this.tweens.add({
      targets: this.ambient,
      volume: mapping.volume,
      duration: 500,
    });
  }

  private syncAmbient(): void {
    this.setAmbient(time.currentSeasonIndex);
  }
}
