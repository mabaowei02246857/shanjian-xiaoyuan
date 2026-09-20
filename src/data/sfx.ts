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

/** 事件名 → 音效键与音量 */
export interface SfxMapping {
  /** public/audio/ 下的文件名（不含扩展名） */
  file: string;
  /** 0..1 */
  volume: number;
  /** 是否为循环播放的环境声 */
  loop?: boolean;
}

/**
 * 操作反馈音：对应 H2「多通道反馈」中的音效通道。
 * 音量都压得较低（0.3–0.5），因为操作音频繁，响一点很快就会吵。
 */
export const SFX: Record<string, SfxMapping> = {
  'plot:acted': { file: 'till', volume: 0.35 },
  'crop:planted': { file: 'sow', volume: 0.4 },
  'crop:watered': { file: 'water', volume: 0.4 },
  'crop:harvested': { file: 'success', volume: 0.45 },
  'trade:sold': { file: 'coin', volume: 0.45 },
  'trade:bought': { file: 'coin', volume: 0.4 },
  'ui:message': { file: 'click', volume: 0.25 },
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
