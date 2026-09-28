# 音效素材授权登记

全部素材来自 [freesound.org](https://freesound.org)，授权均为 **CC0 1.0（Public Domain Dedication）**：
放弃全部权利，可自由商用、改编，**无需署名**。

> CC0 是 Creative Commons 的「公共领域」授权，比 CC-BY（需署名）更宽松。
> 选择 CC0 是为课设交付最省事 —— 报告里只需写「全部 CC0」，无需逐个署名。

## 处理说明

原始素材经 ffmpeg 处理以适配 Web 交付：
- 环境声（鸟鸣/虫鸣/风/雨）：截取前 30 秒、压至 64kbps 单声道 22050Hz
- 操作音（锄地/播种/浇水/货币/成交/点击/成功）：压至 96kbps 单声道 22050Hz
处理不改变其公有领域属性（CC0 允许改编与再分发）。

## 文件与来源对照

| 文件 | 用途 | freesound 音效 ID | 作者 |
| --- | --- | --- | --- |
| till.mp3 | 锄地 | 696531 | dhallcomposer |
| sow.mp3 | 播种 | 516249 | wyronroberth |
| water.mp3 | 浇水 | 533838 | Angellu16 |
| coin.mp3 | 货币/成交 | 699523 | Valenspire |
| trade.mp3 | 买卖成交 | 637735 | kyles |
| click.mp3 | 界面点击 | 253168 | suntemple |
| success.mp3 | 成功提示 | 842513 | PiesHelpfulOven |
| birds.mp3 | 环境声·鸟鸣 | 327447 | freelibras |
| crickets.mp3 | 环境声·虫鸣 | 479041 | felix.blume |
| wind.mp3 | 环境声·风 | 867567 | bassimat |
| rain.mp3 | 环境声·雨 | 171980 | conleec |

完整原始元数据（含未采用的两个候选 sow/water/coin）见仓库外的
`人机交互/音效候选/manifest.json`。

## 第二批：动作音效（2026-09-28 补充）

用户反馈「走路、开门、割草、钓鱼等动作音效欠佳」，而原素材里根本没有这几类。
本节 21 个文件同样全部来自 freesound，**授权均为 CC0 1.0**。

处理方式（比第一批更细，因为这些音要高频重复触发）：
- **去首尾静音**：录音常带零点几秒空白，在操作反馈里就是「按了没反应」的错觉
- **限长**：按「这个音在游戏里该多长」截断（脚步 ≤0.7s、关门 ≤1.2s、开门 ≤1.6s）
- **响度归一化**：不同作者的素材响度差很多，统一到 -4～-7 dBFS 峰值
- **淡入淡出**：3ms 淡入 / 45ms 淡出，避免截断爆音
- 输出：单声道 44100Hz / 128kbps mp3

| 文件 | 用途 | freesound 音效 ID | 作者 | 原始标题 |
| --- | --- | --- | --- | --- |
| step-grass.mp3 | 脚步·草地 | 421135 | GiocoSound | Footstep_Grass_5.wav |
| step-grass-2.mp3 | 脚步·草地 | 390760 | d00121058 | FX_001_footstep_grass_l.wav |
| step-grass-3.mp3 | 脚步·草地 | 38874 | swuing | footstep-grass.wav |
| step-wood.mp3 | 脚步·木地板 | 504019 | Joao_Janz | Wood Floor Classic Shoe Footstep 1_11 |
| step-wood-2.mp3 | 脚步·木地板 | 348355 | Natty23 | Footstep |
| step-sand.mp3 | 脚步·沙石 | 384880 | Ali_6868 | Right Gravel Footstep 5 |
| step-sand-2.mp3 | 脚步·沙石 | 390758 | d00121058 | FX_003_footstep_gravel_l.wav |
| step-sand-3.mp3 | 脚步·沙石 | 386522 | GlennM | left_foot_gravel.wav |
| door-open.mp3 | 开门 | 799456 | copyc4t | Wooden door creak |
| door-open-2.mp3 | 开门 | 674791 | Kranhytt | small wooden creaking attic door opening slo |
| door-close.mp3 | 关门 | 397918 | nozefian | Close Wooden Door Quiet |
| door-close-2.mp3 | 关门 | 397917 | nozefian | Close Wooden Door |
| grass-cut.mp3 | 割草 | 327894 | Kreastricon62 | Bush Cut.wav |
| grass-cut-2.mp3 | 割草 | 540265 | zepurple | cut topiary.wav |
| cast.mp3 | 抛竿 | 725426 | mwchristian95 | Fishing Rod Cast - Swoosh |
| cast-2.mp3 | 抛竿 | 866245 | canberries4 | big_cast_or_snap |
| splash.mp3 | 入水 | 398039 | swordofkings128 | water splash 2 |
| splash-2.mp3 | 入水 | 240278 | kgatto | small plop.wav |
| bite.mp3 | 咬钩 | 571513 | LegitCheese | Soft-Notifications - Bell - Ding-Dong.mp3 |
| bite-2.mp3 | 咬钩 | 268756 | morrisjm | dingaling |
| reel.mp3 | 收线 | 17743 | Krisboruff | Fishing_Reel.wav |

**为什么每类给多个变体**：脚步声一秒可能响五次，同一个采样反复播会立刻
听出「复读机」感；运行时按组轮询，保证相邻两次一定不同（见 `src/data/sfx.ts` 的
`STEP_FILES` 与 `SfxScene.playList`）。

