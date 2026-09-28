/**
 * 音效清单 —— 把「哪个事件该放哪个音」的映射做成纯数据。
 *
 * 为什么单独一张表：事件名是稳定的（events.ts 里的字典），
 * 而「这个事件该配什么音、音量多大」是内容侧的事，会反复调。
 * 分开放之后，调音量/换音不用动播放器的代码，只改这张表。
 *
 * 授权说明：全部素材来自 freesound.org，**均为 CC0**（公共领域，
 * 可商用、无需署名），原始授权登记见 `音效候选/manifest.json`。
 * 任务 1.4「素材选型与授权登记」据此登记为「CC0，无需署名」。
 */

/**
 * 可合成的音效名（实现见 systems/sfxSynth.ts）。
 *
 * 类型定义在 data 层、实现在 systems 层：分层铁律是 `Systems → Data`，
 * 反向依赖（data 引 systems）会被 layering 测试拦下，而这张表按设计
 * 就该和「哪个事件配什么音」放在一起。
 */
export type SynthSfx =
  | 'step-grass'
  | 'step-wood'
  | 'step-sand'
  | 'door-open'
  | 'door-close'
  | 'grass'
  | 'cast'
  | 'splash'
  | 'bite'
  | 'reel'
  | 'till'
  | 'sow'
  | 'water'
  | 'harvest'
  | 'coin'
  | 'click';

/** 事件名 → 音效键与音量 */
export interface SfxMapping {
  /** public/audio/ 下的文件名（不含扩展名） */
  file: string;
  /**
   * 额外变体，与 file 一起**轮换播放**。
   *
   * 为什么需要：脚步一秒可能响五次，同一个采样反复播会立刻听出「复读机」感。
   * 素材库里的同类音效本来就有多条（见下面的 STEP_FILES），轮着用最省事。
   */
  variants?: string[];
  /** 0..1 */
  volume: number;
  /** 是否为循环播放的环境声 */
  loop?: boolean;
  /**
   * mp3 不可用时的合成替身。
   *
   * 存在的理由：**单文件版（file:// 双击打开）加载不到 public 下的音频文件**，
   * 于是所有 mp3 音效都是哑的。合成音由代码生成，任何环境都能响 ——
   * 所以「有 mp3 用 mp3（音质好），没有就用合成音（至少有反馈）」。
   */
  synth?: SynthSfx;
}

/**
 * 操作反馈音：对应 H2「多通道反馈」中的音效通道。
 * 音量都压得较低（0.3–0.5），因为操作音频繁，响一点很快就会吵。
 */
export const SFX: Record<string, SfxMapping> = {
  'plot:acted': { file: 'till', volume: 0.35, synth: 'till' },
  'crop:planted': { file: 'sow', volume: 0.4, synth: 'sow' },
  'crop:watered': { file: 'water', volume: 0.4, synth: 'water' },
  'crop:harvested': { file: 'success', volume: 0.45, synth: 'harvest' },
  'trade:sold': { file: 'coin', volume: 0.45, synth: 'coin' },
  'trade:bought': { file: 'coin', volume: 0.4, synth: 'coin' },
  'ui:message': { file: 'click', volume: 0.25, synth: 'click' },
};

// ---------------------------------------------------------------------------
// 需要看 payload 才能决定放什么音的分组
//
// 这些不走上面那张「一个事件一个固定音」的静态表，由 SfxScene 手动分派
// （脚步按地形、清杂物按种类、抛竿按力度）。放在这里而不是散在场景代码里，
// 是为了让「一共需要哪些音频文件」这件事能在一处看全 —— SfxScene 的
// preload 正是遍历这些数组来预加载的。
// ---------------------------------------------------------------------------

/**
 * 脚步声：按地形分三组，每组多个变体轮换。
 *
 * 三组对应三种地面：屋里木地板、河岸沙石、其余（院子/村子）草地。
 * 每组给多个变体是有意的 —— 脚步是全场最高频的音效，
 * 只用一个采样会立刻听出机械感。
 *
 * **数组顺序 = 轮换顺序**，所以第一个就是进游戏最先听到的那个。
 * 下面的首选是玩家逐条试听后定的（2026-09-28）：草地与木地板选 2#、沙石保持 1#。
 */
export const STEP_FILES: Record<'grass' | 'wood' | 'sand', readonly string[]> = {
  grass: ['step-grass-2', 'step-grass', 'step-grass-3'],
  wood: ['step-wood-2', 'step-wood'],
  sand: ['step-sand', 'step-sand-2', 'step-sand-3'],
};

/**
 * 开关门：进门是推门的吱呀、出门是带门的闷响 —— 两个音不同，不用看画面就知道进出。
 * 数组顺序即轮换顺序；出门的首选是玩家试听后选的 2#。
 */
export const DOOR_FILES: Record<'enter' | 'leave', readonly string[]> = {
  enter: ['door-open', 'door-open-2'],
  leave: ['door-close-2', 'door-close'],
};

/** 割草（镰刀割杂草）：高频「唰」，与锄地的闷响区分开 */
export const GRASS_FILES: readonly string[] = ['grass-cut', 'grass-cut-2'];

/** 钓鱼四声：抛竿 → 入水 → 咬钩 → 收线 */
export const FISHING_FILES: Record<'cast' | 'splash' | 'bite' | 'reel', readonly string[]> = {
  cast: ['cast', 'cast-2'],
  splash: ['splash', 'splash-2'],
  bite: ['bite', 'bite-2'],
  reel: ['reel'],
};

/**
 * 环境声：随节气变化，对应 3.2「时钟、光照、环境声三通道」。
 *
 * 四个节气各配一种环境声，让「换季」这件事不只在画面上、也在耳朵里发生：
 *   芒种（初夏）→ 鸟鸣；小暑/大暑（盛夏）→ 蝉鸣（用虫鸣近似）；
 *   立秋/处暑（初秋）→ 风；白露/秋分（深秋）→ 雨。
 */
export const AMBIENT_BY_SEASON: Record<string, SfxMapping> = {
  mangzhong: { file: 'birds', volume: 0.12, loop: true },
  xiazhi: { file: 'crickets', volume: 0.1, loop: true },
  xiaoshu: { file: 'crickets', volume: 0.12, loop: true },
  dashu: { file: 'crickets', volume: 0.14, loop: true },
  liqiu: { file: 'wind', volume: 0.12, loop: true },
  chushu: { file: 'wind', volume: 0.14, loop: true },
  bailu: { file: 'rain', volume: 0.12, loop: true },
  qiufen: { file: 'rain', volume: 0.14, loop: true },
};

/** 音频文件的根路径（public/ 下的文件构建后原样进产物根目录） */
export const AUDIO_BASE = 'audio';
