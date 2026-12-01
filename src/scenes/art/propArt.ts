/**
 * 晒场 / 渡口 / 村落的中式器物插画资源表（2026-11-20）。
 *
 * 这些位置原来是 Graphics 画的纯色方块 —— 陶缸是「深棕矩形 + 两层台阶」，
 * 晒匾是「浅棕矩形 + 一边框」，摊位是「三层色条」。在 5 倍相机下全是色块，
 * 和已经换成插画的房子、树、鸡鸭、角色躯干完全不是一套语言。
 *
 * 贴图尺寸已按调用处的用法反算（缸 34 高、匾 28 高、晒秋架 40 高、
 * 竹 66 高、水车 56 高、灯笼 26 高、摊 72 高），
 * 调用方直接按世界像素摆放，不再二次 setScale。
 */
import bambooUrl from '../../assets/props/bamboo.png?inline';
import barnChickenUrl from '../../assets/props/barn-chicken.png?inline';
import barnCowUrl from '../../assets/props/barn-cow.png?inline';
import barnPigUrl from '../../assets/props/barn-pig.png?inline';
import caveFloorUrl from '../../assets/props/cave-floor.png?inline';
import bridgePropUrl from '../../assets/props/bridge.png?inline';
import chickenPropUrl from '../../assets/props/chicken.png?inline';
import cowPropUrl from '../../assets/props/cow.png?inline';
import eggPropUrl from '../../assets/props/egg.png?inline';
import jarUrl from '../../assets/props/jar.png?inline';
import nestPropUrl from '../../assets/props/nest.png?inline';
import npcChenUrl from '../../assets/props/npc-chen.png?inline';
import npcManUrl from '../../assets/props/npc-man.png?inline';
import npcYunUrl from '../../assets/props/npc-yun.png?inline';
import pigPropUrl from '../../assets/props/pig.png?inline';
import portraitChenUrl from '../../assets/props/portrait-chen.png?inline';
import portraitManUrl from '../../assets/props/portrait-man.png?inline';
import portraitYunUrl from '../../assets/props/portrait-yun.png?inline';
import rackUrl from '../../assets/props/rack.png?inline';
import trayUrl from '../../assets/props/tray.png?inline';
import treeOakUrl from '../../assets/props/tree-oak.png?inline';
import treePineUrl from '../../assets/props/tree-pine.png?inline';
import waterwheelUrl from '../../assets/props/waterwheel.png?inline';
import bedUrl from '../../assets/props/bed.png?inline';
import bookshelfUrl from '../../assets/props/bookshelf.png?inline';
import cabinetUrl from '../../assets/props/cabinet.png?inline';
import doorCurtainUrl from '../../assets/props/door-curtain.png?inline';
import doorLeafUrl from '../../assets/props/door-leaf.png?inline';
import frameCaveUrl from '../../assets/props/frame-cave.png?inline';
import frameWoodUrl from '../../assets/props/frame-wood.png?inline';
import gateWoodUrl from '../../assets/props/gate-wood.png?inline';
import hillsideUrl from '../../assets/props/hillside.png?inline';
import haybaleUrl from '../../assets/props/haybale.png?inline';
import plantUrl from '../../assets/props/plant.png?inline';
import scarecrowUrl from '../../assets/props/scarecrow.png?inline';
import sideboardUrl from '../../assets/props/sideboard.png?inline';
import tableUrl from '../../assets/props/table.png?inline';
import wardrobeUrl from '../../assets/props/wardrobe.png?inline';
import waterjarUrl from '../../assets/props/waterjar.png?inline';
import stoolUrl from '../../assets/props/stool.png?inline';
import teatableUrl from '../../assets/props/teatable.png?inline';
import cushionUrl from '../../assets/props/cushion.png?inline';
import ricejarUrl from '../../assets/props/ricejar.png?inline';
import grainstoreUrl from '../../assets/props/grainstore.png?inline';
import firewoodUrl from '../../assets/props/firewood.png?inline';
import oillampUrl from '../../assets/props/oillamp.png?inline';
import teaserviceUrl from '../../assets/props/teaservice.png?inline';
import bucketUrl from '../../assets/props/bucket.png?inline';
import scrollUrl from '../../assets/props/scroll.png?inline';
import bambooBlindUrl from '../../assets/props/bamboo-blind.png?inline';
import hangGarlandUrl from '../../assets/props/hang-garland.png?inline';
import benchUrl from '../../assets/props/bench.png?inline';
import woodchestUrl from '../../assets/props/woodchest.png?inline';
import basketUrl from '../../assets/props/basket.png?inline';
import winejarUrl from '../../assets/props/winejar.png?inline';

export interface PropArtAsset {
  key: string;
  url: string;
}

/** 陶土酱缸（斗笠盖 + 红绳 + 「酱」字）：晒场三只，也是可交互点位本体 */
export const PROP_JAR: PropArtAsset = { key: 'sjy-prop-jar', url: jarUrl };

/** 竹编晒匾（摊着红辣椒与南瓜片）：晒场随手摆两三只 */
export const PROP_TRAY: PropArtAsset = { key: 'sjy-prop-tray', url: trayUrl };

/** 晒秋竹架（挂辣椒串 / 玉米 / 葫芦）：晒场的竖向景物 */
export const PROP_RACK: PropArtAsset = { key: 'sjy-prop-rack', url: rackUrl };

/** 中式竹丛：村口与河岸的绿化 */
export const PROP_BAMBOO: PropArtAsset = { key: 'sjy-prop-bamboo', url: bambooUrl };

/** 木制水车：渡口引水用，轮子会转 */
export const PROP_WATERWHEEL: PropArtAsset = { key: 'sjy-prop-waterwheel', url: waterwheelUrl };

/** 可砍阔叶树（树疤 + 团簇树冠 + 根部短草）：树林的两个变体之一 */
export const PROP_TREE_OAK: PropArtAsset = { key: 'sjy-prop-tree-oak', url: treeOakUrl };

/** 可砍松柏（弯干 + 三层云片针叶）：树林的另一变体，中式山野的常见树 */
export const PROP_TREE_PINE: PropArtAsset = { key: 'sjy-prop-tree-pine', url: treePineUrl };

/**
 * 三位邻居的全身插画（2026-11-20）。
 *
 * 原先是 makeNpcTextures 画的方块小人：一顶方块帽 + 一块纯色身体 +
 * 两条深色裤腿。玩家自己已经是「草帽 + 衬衫 + 背带裤」的插画躯干，
 * 一屏里站着两种画风的人，NPC 那边的方块感特别扎眼。
 * 现在按 NPC id 给每人一张全身插画，与角色同一套语言（粗描边 + 扁平色块）。
 */
export const NPC_ART: Record<string, PropArtAsset> = {
  N01: { key: 'sjy-npc-chen', url: npcChenUrl },
  N02: { key: 'sjy-npc-yun', url: npcYunUrl },
  N03: { key: 'sjy-npc-man', url: npcManUrl },
};

/** 缺图（单文件版 / 加载失败）时回退 makeNpcTextures 的方块小人 */
export const NPC_ART_LIST: PropArtAsset[] = Object.values(NPC_ART);

/**
 * 邻居对话头像（2026-11-20）。
 *
 * 对话框右侧那块 104px 方框，原来裁的是 makeNpcTextures 的 32×44 方块小人
 * 上半身 —— 放到 4 倍大之后，一格颜色就是一台阶，和地图上已经换成插画的
 * 邻居同屏两套画风。这里按同一套键（N01/N02/N03）给每人一张 224×224 的
 * 半身插画：正面、头肩入画、平涂米黄暖底，与 propArt 的邻居全身图同色系
 * （陈伯灰毡帽土褐褂 / 阿云青灰布巾藕粉靛蓝 / 小满麦穗草帽橙黄短衫）。
 */
export const PORTRAIT_ART: Record<string, PropArtAsset> = {
  N01: { key: 'sjy-portrait-N01', url: portraitChenUrl },
  N02: { key: 'sjy-portrait-N02', url: portraitYunUrl },
  N03: { key: 'sjy-portrait-N03', url: portraitManUrl },
};

export const PORTRAIT_ART_LIST: PropArtAsset[] = Object.values(PORTRAIT_ART);

/**
 * 院子里三只家畜的插画（2026-11-20）。
 *
 * 原来是 style/*.png 的 16px 像素帧、2.4–2.7 倍放大 —— 一格鸡被拉到 25px，
 * 每根羽毛都是一块方形色，是全场最明显的「像素残留」。
 * 换成按世界像素出图的插画后，调用处不再乘放大系数（scale = 1）。
 */
export const PROP_COW: PropArtAsset = { key: 'sjy-prop-cow', url: cowPropUrl };
export const PROP_PIG: PropArtAsset = { key: 'sjy-prop-pig', url: pigPropUrl };
export const PROP_CHICKEN: PropArtAsset = { key: 'sjy-prop-chicken', url: chickenPropUrl };

/**
 * 院子西侧三座畜棚（2026-11-24 AI 生图重做）。
 *
 * 原先是 `makeHouseVariant` 用同一张木屋轮廓换屋顶/墙色，三棚只靠颜色区分。
 * 现在各给一张 128×112 的透明底棚体插画：茅草鸡棚、赤陶瓦猪棚、苔瓦牛棚，
 * 都带粗描边与木/草细节，与院里的家畜、器物插画同一套语言。缺图时仍回退木屋变体。
 */
export const PROP_BARN_CHICKEN: PropArtAsset = { key: 'sjy-prop-barn-chicken', url: barnChickenUrl };
export const PROP_BARN_PIG: PropArtAsset = { key: 'sjy-prop-barn-pig', url: barnPigUrl };
export const PROP_BARN_COW: PropArtAsset = { key: 'sjy-prop-barn-cow', url: barnCowUrl };

/** 院中池塘上的中式小板桥：原来的 style/bridge 是像素帧，缩 0.68 后满桥面都是方块 */
export const PROP_BRIDGE: PropArtAsset = { key: 'sjy-prop-bridge', url: bridgePropUrl };

/** 草编鸡窝（2026-11-21 仿主人参考图重做，40×27）：圆鼓草篮、辫边窝口、菱形编织纹、深褐窝心 */
export const PROP_NEST: PropArtAsset = { key: 'sjy-prop-nest', url: nestPropUrl };

/** 鸡蛋拾取图标（2026-11-21 圆润版，18×24）：饱满卵形白蛋、右浅灰阴影、粗深褐描边；场景里按窝位取直立/微歪/侧躺姿态坐进窝心 */
export const PROP_EGG: PropArtAsset = { key: 'sjy-prop-egg', url: eggPropUrl };

/** 屋内家具（2026-11-22）：替代 createRoom / drawNeighborRoom 里的程序化色块家具，缺图回退原 Graphics 色块 */
export const PROP_BED: PropArtAsset = { key: 'sjy-prop-bed', url: bedUrl };
export const PROP_TABLE: PropArtAsset = { key: 'sjy-prop-table', url: tableUrl };
export const PROP_BOOKSHELF: PropArtAsset = { key: 'sjy-prop-bookshelf', url: bookshelfUrl };
export const PROP_WARDROBE: PropArtAsset = { key: 'sjy-prop-wardrobe', url: wardrobeUrl };
export const PROP_CABINET: PropArtAsset = { key: 'sjy-prop-cabinet', url: cabinetUrl };
export const PROP_SIDEBOARD: PropArtAsset = { key: 'sjy-prop-sideboard', url: sideboardUrl };
export const PROP_WATERJAR: PropArtAsset = { key: 'sjy-prop-waterjar', url: waterjarUrl };
export const PROP_PLANT: PropArtAsset = { key: 'sjy-prop-plant', url: plantUrl };

/**
 * 室内新增陈设四组（2026-11-25 AI 生图补品类）。
 *
 * 屋内横向铺满 3200px（100 格）可走区，原有八件家具在中段 1700–2400px 留下
 * 一整段约 700px 的空地，三间邻居屋更只有床、桌、柜、地毯。这十二件按四组
 * 补进去：坐具茶几 / 粮储收纳 / 生活器物 / 墙面装饰，都是透明底、扁平暖木色、
 * 粗深褐描边的同一套画风。尺寸按调用处世界像素出图（40–76 高），不再 setScale。
 */
/** 坐具茶几：木矮凳 / 矮方几 / 草编蒲团 */
export const PROP_STOOL: PropArtAsset = { key: 'sjy-prop-stool', url: stoolUrl };
export const PROP_TEATABLE: PropArtAsset = { key: 'sjy-prop-teatable', url: teatableUrl };
export const PROP_CUSHION: PropArtAsset = { key: 'sjy-prop-cushion', url: cushionUrl };
/** 粮储收纳：陶米缸 / 竹编粮囤 / 劈柴垛 */
export const PROP_RICEJAR: PropArtAsset = { key: 'sjy-prop-ricejar', url: ricejarUrl };
export const PROP_GRAINSTORE: PropArtAsset = { key: 'sjy-prop-grainstore', url: grainstoreUrl };
export const PROP_FIREWOOD: PropArtAsset = { key: 'sjy-prop-firewood', url: firewoodUrl };
/** 生活器物：陶油灯 / 茶具托盘 / 水桶扁担 */
export const PROP_OILLAMP: PropArtAsset = { key: 'sjy-prop-oillamp', url: oillampUrl };
export const PROP_TEASERVICE: PropArtAsset = { key: 'sjy-prop-teaservice', url: teaserviceUrl };
export const PROP_BUCKET: PropArtAsset = { key: 'sjy-prop-bucket', url: bucketUrl };
/** 墙面装饰：中堂挂画 / 竹帘 / 五谷挂饰 */
export const PROP_SCROLL: PropArtAsset = { key: 'sjy-prop-scroll', url: scrollUrl };
export const PROP_BAMBOO_BLIND: PropArtAsset = { key: 'sjy-prop-bamboo-blind', url: bambooBlindUrl };
export const PROP_HANG_GARLAND: PropArtAsset = { key: 'sjy-prop-hang-garland', url: hangGarlandUrl };

/** 第二批四件（2026-11-25）：木长凳 / 带锁老木箱 / 竹编笸箩 / 陶酒坛 —— 补室内中后段稀薄的一段 */
export const PROP_BENCH: PropArtAsset = { key: 'sjy-prop-bench', url: benchUrl };
export const PROP_WOODCHEST: PropArtAsset = { key: 'sjy-prop-woodchest', url: woodchestUrl };
export const PROP_BASKET: PropArtAsset = { key: 'sjy-prop-basket', url: basketUrl };
export const PROP_WINEJAR: PropArtAsset = { key: 'sjy-prop-winejar', url: winejarUrl };
/** 洞内碎石裂岩地面平铺纹理（320×320）：替代 createCave 的程序化泥地底色与隔行深浅 */
export const PROP_CAVE_FLOOR: PropArtAsset = { key: 'sjy-prop-cave-floor', url: caveFloorUrl };
/** 矿洞户外岩坡背景（320×96）：替代洞口后方灰蓝岩壁长条色块；洞口与门框由门户层画 */
export const PROP_HILLSIDE: PropArtAsset = { key: 'sjy-prop-hillside', url: hillsideUrl };
/** 农田稻草人（竖长）：替代田东侧立杆横架衣片草帽的程序化色块 */
export const PROP_SCARECROW: PropArtAsset = { key: 'sjy-prop-scarecrow', url: scarecrowUrl };
/** 干草捆（横长）：替代田东侧两捆黄色矩形草垛色块，场景里摆两捆 */
export const PROP_HAYBALE: PropArtAsset = { key: 'sjy-prop-haybale', url: haybaleUrl };
/** 门扇 / 布帘（20×56、17×44）：替代门内程序化门扇与布帘色块，绕门轴的开门动作不变 */
export const PROP_DOOR_LEAF: PropArtAsset = { key: 'sjy-prop-door-leaf', url: doorLeafUrl };
export const PROP_DOOR_CURTAIN: PropArtAsset = { key: 'sjy-prop-door-curtain', url: doorCurtainUrl };
/** 出口牌坊（214×43）：替代村口门框两柱一枋色块；匾额底板与地名文字仍由 Graphics 贴 */
export const PROP_GATE_WOOD: PropArtAsset = { key: 'sjy-prop-gate-wood', url: gateWoodUrl };
/** 门门框位图（62×69，门洞镂空）：木门框 / 灰岩门框，备用；默认仍走程序化柱楣 */
export const PROP_FRAME_WOOD: PropArtAsset = { key: 'sjy-prop-frame-wood', url: frameWoodUrl };
export const PROP_FRAME_CAVE: PropArtAsset = { key: 'sjy-prop-frame-cave', url: frameCaveUrl };

/** 场景 preload 逐一 load.image；create 里统一切线性过滤（柔边描边图放大不能走 NEAREST） */
export const PROP_ART_LIST: PropArtAsset[] = [
  PROP_JAR,
  PROP_TRAY,
  PROP_RACK,
  PROP_BAMBOO,
  PROP_WATERWHEEL,
  PROP_TREE_OAK,
  PROP_TREE_PINE,
  ...NPC_ART_LIST,
  PROP_COW,
  PROP_PIG,
  PROP_CHICKEN,
  PROP_BARN_CHICKEN,
  PROP_BARN_PIG,
  PROP_BARN_COW,
  PROP_BRIDGE,
  PROP_NEST,
  PROP_EGG,
  PROP_BED,
  PROP_TABLE,
  PROP_BOOKSHELF,
  PROP_WARDROBE,
  PROP_CABINET,
  PROP_SIDEBOARD,
  PROP_WATERJAR,
  PROP_PLANT,
  PROP_STOOL,
  PROP_TEATABLE,
  PROP_CUSHION,
  PROP_RICEJAR,
  PROP_GRAINSTORE,
  PROP_FIREWOOD,
  PROP_OILLAMP,
  PROP_TEASERVICE,
  PROP_BUCKET,
  PROP_SCROLL,
  PROP_BAMBOO_BLIND,
  PROP_HANG_GARLAND,
  PROP_BENCH,
  PROP_WOODCHEST,
  PROP_BASKET,
  PROP_WINEJAR,
  PROP_CAVE_FLOOR,
  PROP_HILLSIDE,
  PROP_SCARECROW,
  PROP_HAYBALE,
  PROP_DOOR_LEAF,
  PROP_DOOR_CURTAIN,
  PROP_GATE_WOOD,
  PROP_FRAME_WOOD,
  PROP_FRAME_CAVE,
];
