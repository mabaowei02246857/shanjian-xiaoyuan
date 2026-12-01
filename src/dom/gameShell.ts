import './gameShell.css';

import { bus, economy, hotbar, inventory, quest, skill, store, time, weather } from '../context';
import { CROPS } from '../data/crops';
import { ITEM_BY_ID, produceId, seedId, type ItemConfig } from '../data/items';
import { PRODUCE_ART, SEED_ART } from '../scenes/art/cropArt';
import { ITEM_ART } from '../scenes/art/itemArt';
import { LEVEL_THRESHOLDS, MAX_SKILL_LEVEL } from '../data/skills';
import { WEATHER_LABEL, type WeatherType } from '../data/weather';

interface ShellLogEntry {
  day: number;
  text: string;
}

interface UISceneBridge {
  toggleMenuPanel?: () => void;
  toggleShop?: () => void;
  toggleCollectionPanel?: () => void;
  toggleSkillPanel?: () => void;
}

const LEVEL_TITLES = ['初到山间', '山居人家', '种春好手', '南坡熟人', '小院主人'];
const WEATHER_NOTES: Record<WeatherType, string> = {
  sunny: '微风',
  cloudy: '云影',
  rain: '檐声',
};

/** 天气图标符号（晴 / 阴 / 雨），与顶栏文字播报配套 */
const WEATHER_ICON: Record<WeatherType, string> = {
  sunny: '☀',
  cloudy: '☁',
  rain: '☂',
};

const logEntries: ShellLogEntry[] = [];
const activeModals = new Set<string>();
let shell: HTMLElement | null = null;
/** 当前所处区域名（由场景层 `region:changed` 广播，顶栏常驻显示；不另存区域坐标状态） */
let currentRegionName = '院子';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function uiScene(): UISceneBridge | null {
  const probe = (window as unknown as {
    __SJY__?: {
      game?: {
        scene?: {
          getScene?: (key: string) => unknown;
        };
      };
    };
  }).__SJY__;
  return (probe?.game?.scene?.getScene?.('UIScene') as UISceneBridge | undefined) ?? null;
}

function callUi(method: keyof UISceneBridge): void {
  const scene = uiScene();
  scene?.[method]?.();
}

function addLog(text: string, day = time.currentDay): void {
  const last = logEntries[0];
  if (last?.day === day && last.text === text) return;
  logEntries.unshift({ day, text });
  if (logEntries.length > 6) logEntries.length = 6;
  renderDiary();
}

function setModal(name: string, open: boolean): void {
  if (open) activeModals.add(name);
  else activeModals.delete(name);
  if (shell) {
    shell.classList.toggle('is-modal-open', activeModals.size > 0);
  }
}

/**
 * 左右面板的收起状态（2026-11-18）。
 *
 * 存下来是为了「切区回来 / 刷新页面」不再把玩家刚收起的面板又弹出来 ——
 * 收起本身是一个持续性的版面选择，不是一次性的动作。
 * 走 context 的 store（`systems/storage.ts` 的 KVStore 适配器）而不是直接
 * 摸 localStorage：分层铁律里只有那一个文件允许触碰它，隐私模式下也是
 * 由它统一退回内存实现，这里不需要再重复一套 try/catch。
 */
const PANEL_STATE_KEY = 'sjy-shell-panels';
type PanelSide = 'left' | 'right';

const panelState: Record<PanelSide, boolean> = (() => {
  const raw = store.get(PANEL_STATE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<Record<PanelSide, boolean>>;
      return { left: parsed.left === true, right: parsed.right === true };
    } catch {
      /* 存的是坏 JSON（旧版本残留或手工改过）：当没收起 */
    }
  }
  return { left: false, right: false };
})();

function savePanelState(): void {
  store.set(PANEL_STATE_KEY, JSON.stringify(panelState));
}

const PANEL_TITLES: Record<PanelSide, { open: string; closed: string; expand: string; collapse: string }> = {
  left: { open: '‹', closed: '›', expand: '展开左侧小院状态', collapse: '收起左侧小院状态' },
  right: { open: '›', closed: '‹', expand: '展开右侧商店与农事', collapse: '收起右侧商店与农事' },
};

/**
 * 版面变化通知的延时句柄。
 *
 * 中央画框的 left/right 是 240ms 的过渡动画，点下把手的那一刻 rect 还是
 * 过渡起点 —— 这时发事件，FarmScene 现算出来的内边距是上一套版面，
 * 相机 bounds 就会「慢一拍」（实测：连点两次，bounds 依次落后一个状态）。
 * 所以等动画走完再通知；连点时只保留最后一次。
 */
let layoutNotifyTimer = 0;

/**
 * 应用某一侧面板的收起状态。
 *
 * `notify` 为 false 时只改版面、不发事件 —— 首次挂载时场景还没建好，
 * 发了也没人接，反而让初始化路径多一次无意义的总线调用。
 */
function applyPanelState(side: PanelSide, collapsed: boolean, notify = true): void {
  if (!shell) return;
  panelState[side] = collapsed;
  shell.classList.toggle(`is-panel-${side}-collapsed`, collapsed);

  const panel = shell.querySelector<HTMLElement>(`#hs-${side}-panel`);
  if (panel) {
    if (collapsed) panel.setAttribute('aria-hidden', 'true');
    else panel.removeAttribute('aria-hidden');
  }

  const handle = shell.querySelector<HTMLElement>(`[data-shell-action="toggle-${side}-panel"]`);
  if (handle) {
    const copy = PANEL_TITLES[side];
    handle.textContent = collapsed ? copy.closed : copy.open;
    handle.title = collapsed ? copy.expand : copy.collapse;
    handle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }

  savePanelState();
  // 中央画框宽度变了 → 相机安全内边距要重算（FarmScene 订阅这条）。
  // 等过渡动画走完再发，见 layoutNotifyTimer 的注释。
  if (notify) {
    window.clearTimeout(layoutNotifyTimer);
    layoutNotifyTimer = window.setTimeout(() => {
      bus.emit('shell:layoutChanged', {});
    }, 280);
  }
}


function farmingLevel() {
  const farming = skill.progress().find((entry) => entry.skill === 'farming');
  if (!farming) {
    return { level: 0, xp: 0, toNext: 0, maxed: false, progress: 0 };
  }
  const currentFloor = LEVEL_THRESHOLDS[farming.level] ?? 0;
  const nextFloor = LEVEL_THRESHOLDS[farming.level + 1] ?? currentFloor;
  const span = Math.max(1, nextFloor - currentFloor);
  return {
    ...farming,
    progress: farming.maxed ? 100 : Math.max(0, Math.min(100, ((farming.xp - currentFloor) / span) * 100)),
  };
}

function renderTopbar(): void {
  if (!shell) return;
  const season = time.currentSeason;
  const currentWeather = weather.currentWeather;
  const day = shell.querySelector<HTMLElement>('[data-shell="day"]');
  const weatherText = shell.querySelector<HTMLElement>('[data-shell="weather"]');
  const weatherIcon = shell.querySelector<HTMLElement>('[data-shell="weather-icon"]');
  const seasonSeal = shell.querySelector<HTMLElement>('[data-shell="season-seal"]');
  const money = shell.querySelector<HTMLElement>('[data-shell="money"]');
  const basket = shell.querySelector<HTMLElement>('[data-shell="basket"]');
  const progress = shell.querySelector<HTMLElement>('[data-shell="day-progress"]');
  const timeLeft = shell.querySelector<HTMLElement>('[data-shell="time-left"]');

  if (day) day.textContent = `第 ${time.currentDay} 日`;
  if (weatherText) {
    weatherText.textContent = `${WEATHER_LABEL[currentWeather]} · ${WEATHER_NOTES[currentWeather]}`;
  }
  if (weatherIcon) weatherIcon.textContent = WEATHER_ICON[currentWeather];
  if (seasonSeal) seasonSeal.textContent = season.name.slice(0, 1);
  if (money) money.textContent = `${economy.money}`;
  if (basket) basket.textContent = `${inventory.usedSlots}/${inventory.capacity}`;
  if (progress) progress.style.width = `${Math.round(time.dayProgress * 100)}%`;
  if (timeLeft) {
    const minutes = Math.max(1, Math.ceil(time.msUntilNextDay / 60_000));
    timeLeft.textContent = `${season.name} · ${season.palette} · 约剩 ${minutes} 分`;
  }
  const regionChip = shell.querySelector<HTMLElement>('[data-shell="region"]');
  if (regionChip) regionChip.textContent = currentRegionName;
  shell.dataset.weather = currentWeather;
}

function renderLevel(): void {
  if (!shell) return;
  const farming = farmingLevel();
  const displayLevel = farming.level + 1;
  const badge = shell.querySelector<HTMLElement>('[data-shell="level-badge"]');
  const title = shell.querySelector<HTMLElement>('[data-shell="level-title"]');
  const progress = shell.querySelector<HTMLElement>('[data-shell="level-progress"]');
  const note = shell.querySelector<HTMLElement>('[data-shell="level-note"]');
  if (badge) badge.textContent = `Lv. ${displayLevel}`;
  if (title) title.textContent = LEVEL_TITLES[farming.level] ?? '小院主人';
  if (progress) progress.style.width = `${farming.progress}%`;
  if (note) {
    note.textContent = farming.level >= MAX_SKILL_LEVEL || farming.toNext <= 0
      ? '耕作手艺已经纯熟'
      : `再获得 ${farming.toNext} 点耕种经验即可升级`;
  }
}

function renderQuest(): void {
  if (!shell) return;
  const current = quest.currentQuest();
  const title = shell.querySelector<HTMLElement>('[data-shell="quest-title"]');
  const copy = shell.querySelector<HTMLElement>('[data-shell="quest-copy"]');
  const progress = shell.querySelector<HTMLElement>('[data-shell="quest-progress"]');
  const count = shell.querySelector<HTMLElement>('[data-shell="quest-count"]');
  const reward = shell.querySelector<HTMLElement>('[data-shell="quest-reward"]');

  if (!current) {
    if (title) title.textContent = '今日无事';
    if (copy) copy.textContent = '告示板空着，正好照看田垄。';
    if (progress) progress.style.width = '0%';
    if (count) count.textContent = '空闲';
    if (reward) reward.textContent = '慢慢过一天';
    return;
  }

  const item = ITEM_BY_ID.get(current.template.itemId);
  const have = inventory.countOf(current.template.itemId);
  const percent = Math.min(100, (have / current.template.qty) * 100);
  if (title) title.textContent = current.done ? '委托已交付' : '今日委托';
  if (copy) copy.textContent = current.template.brief;
  if (progress) progress.style.width = `${current.done ? 100 : percent}%`;
  if (count) {
    count.textContent = current.done
      ? '已经办好'
      : `${item?.name ?? '所需物品'} ${Math.min(have, current.template.qty)} / ${current.template.qty}`;
  }
  if (reward) reward.textContent = `报酬 ${current.template.rewardMoney} 文`;
}

function cropMonogram(kind: string): string {
  if (kind === 'seed') return '种';
  if (kind === 'material') return '材';
  return '收';
}

/**
 * 物品插画图标的 dataURL；未收录物品（鱼饵 / 鱼 / 其余采集加工物资）
 * 返回 null，行首回落到原有色块字标。判定口径与背包格、商店行保持一致。
 */
function cropIconUrl(item: ItemConfig): string | null {
  const itemArt = ITEM_ART[item.id];
  if (itemArt) return itemArt.url;
  if (item.kind === 'seed') return SEED_ART[item.cropId]?.url ?? null;
  if (item.kind === 'produce' && /^C\d{2}$/.test(item.cropId)) {
    return PRODUCE_ART[item.cropId]?.url ?? null;
  }
  return null;
}

function seasonalSeedIds(): string[] {
  const season = time.currentSeason.id;
  const seasonal = CROPS
    .filter((crop) => crop.sowSeason === season || crop.lateSeasons?.includes(season))
    .map((crop) => seedId(crop.id));
  const seasonalSet = new Set(seasonal);
  const remaining = CROPS
    .map((crop) => seedId(crop.id))
    .filter((itemId) => !seasonalSet.has(itemId));
  return [...seasonal, ...remaining];
}

function renderCrops(): void {
  if (!shell) return;
  const target = shell.querySelector<HTMLElement>('[data-shell="crops"]');
  const summary = shell.querySelector<HTMLElement>('[data-shell="basket-summary"]');
  if (!target) return;

  const rows: Array<{ itemId: string; count: number }> = [
    ...inventory.seeds().slice(0, 3),
    ...inventory.produces().slice(0, 2),
  ];
  const seen = new Set(rows.map((slot) => slot.itemId));
  for (const itemId of seasonalSeedIds()) {
    if (rows.length >= 5) break;
    if (seen.has(itemId)) continue;
    seen.add(itemId);
    rows.push({ itemId, count: inventory.countOf(itemId) });
  }
  if (summary) summary.textContent = `${inventory.usedSlots} / ${inventory.capacity} 格`;

  if (rows.length === 0) {
    target.innerHTML = '<p class="hs-empty">竹篮还是空的。</p>';
    return;
  }

  target.innerHTML = rows.map((slot) => {
    const item = ITEM_BY_ID.get(slot.itemId);
    if (!item) return '';
    const selected = item.kind === 'seed' && hotbar.selectedSeedItemId === item.id;
    const canSelect = item.kind === 'seed' && slot.count > 0;
    const tag = canSelect ? 'button' : 'div';
    const typeAttr = canSelect ? ' type="button"' : '';
    const action = canSelect ? ` data-select-seed="${escapeHtml(item.id)}"` : '';
    const iconUrl = cropIconUrl(item);
    const iconHtml = iconUrl
      ? `<img class="hs-crop-icon hs-crop-icon--img" src="${iconUrl}" alt="" aria-hidden="true">`
      : `<span class="hs-crop-icon hs-crop-icon--${item.kind}" aria-hidden="true">${cropMonogram(item.kind)}</span>`;
    return `
      <${tag}
        class="hs-crop-row${selected ? ' is-selected' : ''}${slot.count === 0 ? ' is-empty' : ''}"
        ${typeAttr}${action}
      >
        ${iconHtml}
        <span class="hs-crop-copy">
          <strong>${escapeHtml(item.name)}</strong>
          <small>${slot.count === 0 ? '尚未持有' : item.kind === 'seed' ? '可播种' : '可出售'} · ${item.price} 文</small>
        </span>
        <b class="hs-crop-count">${slot.count}</b>
      </${tag}>
    `;
  }).join('');
}

function renderPrices(): void {
  if (!shell) return;
  const target = shell.querySelector<HTMLElement>('[data-shell="prices"]');
  if (!target) return;
  const rows: Array<{ itemId: string; count: number }> = [...inventory.seeds()];
  const seen = new Set(rows.map((slot) => slot.itemId));
  for (const itemId of seasonalSeedIds()) {
    if (rows.length >= 4) break;
    if (seen.has(itemId)) continue;
    seen.add(itemId);
    rows.push({ itemId, count: inventory.countOf(itemId) });
  }
  const visible = rows.slice(0, 4);
  if (visible.length === 0) {
    target.innerHTML = '<p class="hs-empty">货郎还没有摆出今日种子。</p>';
    return;
  }
  target.innerHTML = visible.map((slot) => {
    const item = ITEM_BY_ID.get(slot.itemId);
    if (!item) return '';
    return `
      <div class="hs-price-row">
        <span>${escapeHtml(item.name)}</span>
        <small>存 ${slot.count}</small>
        <b>${item.price}<i>文</i></b>
      </div>
    `;
  }).join('');
}

function renderDiary(): void {
  if (!shell) return;
  const target = shell.querySelector<HTMLElement>('[data-shell="log"]');
  if (!target) return;
  if (logEntries.length === 0) {
    target.innerHTML = `
      <div class="hs-log-entry">
        <span>第 ${time.currentDay} 日 · ${escapeHtml(time.currentSeason.name)}</span>
        <p>晨雾从南坡慢慢退下去，院子里的叶子还带着水光。</p>
      </div>
      <div class="hs-log-entry">
        <span>天气 · ${WEATHER_LABEL[weather.currentWeather]}</span>
        <p>${weather.currentWeather === 'rain' ? '檐下积着雨水，今天的地不必再浇。' : '沿田垄走一圈，看看哪块地先成熟。'}</p>
      </div>
    `;
    return;
  }
  target.innerHTML = logEntries.slice(0, 4).map((entry) => `
    <div class="hs-log-entry">
      <span>第 ${entry.day} 日</span>
      <p>${escapeHtml(entry.text)}</p>
    </div>
  `).join('');
}

function renderAll(): void {
  renderTopbar();
  renderLevel();
  renderQuest();
  renderCrops();
  renderPrices();
  renderDiary();
}

function bindEvents(): void {
  bus.on('time:changed', () => {
    addLog(`天色翻到了新的一页，${time.currentSeason.name}的风从山坳里吹过来。`);
    renderAll();
  });
  bus.on('weather:changed', () => renderAll());
  bus.on('region:changed', (p) => {
    currentRegionName = p.name;
    renderTopbar();
  });
  bus.on('money:changed', () => renderTopbar());
  bus.on('inventory:changed', () => {
    renderTopbar();
    renderCrops();
    renderQuest();
    renderPrices();
  });
  bus.on('selection:changed', () => renderCrops());
  bus.on('skill:leveledUp', () => renderLevel());
  bus.on('quest:posted', (payload) => {
    addLog(payload.brief, payload.day);
    renderQuest();
  });
  bus.on('quest:fulfilled', (payload) => {
    const item = ITEM_BY_ID.get(payload.itemId);
    addLog(`${item?.name ?? '委托物品'}送到了邻居手里，换回 ${payload.rewardMoney} 文。`);
    renderQuest();
  });
  bus.on('quest:expired', (payload) => {
    addLog(`昨日的委托没有赶上，第 ${payload.day} 日换了新的事。`);
    renderQuest();
  });
  bus.on('crop:harvested', (payload) => {
    const item = ITEM_BY_ID.get(produceId(payload.cropId));
    addLog(`收下${item?.name ?? '一份作物'}，竹篮里又沉了一点。`, payload.day);
  });
  bus.on('trade:bought', (payload) => {
    const item = ITEM_BY_ID.get(payload.itemId);
    addLog(`从货郎那里添了${item?.name ?? '一份货'}，花去 ${payload.total} 文。`);
  });
  bus.on('trade:sold', (payload) => {
    addLog(`把${payload.qty}份${ITEM_BY_ID.get(payload.itemId)?.name ?? '收成'}交给货郎，得 ${payload.total} 文。`);
  });
  bus.on('day:end', (payload) => {
    addLog(`第 ${payload.day} 日收了尾，屋里的灯还亮着。`, payload.day);
  });

  // 整套 HUD 外壳默认隐藏（见 gameShell.css），直到真正进入农场：
  // 首局 / 读档进槽会广播 session:start 或 slot:entered，此时再显示。
  // 标题页 / 开屏阶段不挂这条钩子，外壳保持隐藏，不会压在选档界面上。
  const showShell = () => shell?.classList.add('is-active');
  bus.on('session:start', showShell);
  bus.on('slot:entered', showShell);

  // 退回标题 / 选档页：隐藏整套 HUD，并把遗留的模态遮罩一并清掉 ——
  // 否则下次进槽前若有面板没正常关，is-modal-open 会留在外壳上压住标题页。
  const hideShell = () => {
    activeModals.clear();
    shell?.classList.remove('is-modal-open');
    shell?.classList.remove('is-active');
  };
  bus.on('title:returned', hideShell);

  bus.on('menu:opened', () => setModal('menu', true));
  bus.on('menu:closed', () => setModal('menu', false));
  bus.on('shop:opened', () => setModal('shop', true));
  bus.on('shop:closed', () => setModal('shop', false));
  bus.on('dialogue:opened', () => setModal('dialogue', true));
  bus.on('dialogue:closed', () => setModal('dialogue', false));
  bus.on('journal:opened', () => setModal('journal', true));
  bus.on('journal:closed', () => setModal('journal', false));
  bus.on('help:opened', () => setModal('help', true));
  bus.on('help:closed', () => setModal('help', false));
  bus.on('craft:opened', () => setModal('craft', true));
  bus.on('craft:closed', () => setModal('craft', false));
  bus.on('volume:opened', () => setModal('volume', true));
  bus.on('volume:closed', () => setModal('volume', false));
  bus.on('slot:opened', () => setModal('slot', true));
  bus.on('slot:closed', () => setModal('slot', false));
  bus.on('speed:opened', () => setModal('speed', true));
  bus.on('speed:closed', () => setModal('speed', false));

  shell?.addEventListener('click', (event) => {
    const seedButton = (event.target as Element).closest<HTMLElement>('[data-select-seed]');
    if (seedButton?.dataset.selectSeed) {
      hotbar.select(seedButton.dataset.selectSeed);
      return;
    }

    const action = (event.target as Element).closest<HTMLElement>('[data-shell-action]')?.dataset.shellAction;
    if (!action) return;
    if (action === 'market') callUi('toggleShop');
    if (action === 'menu') callUi('toggleMenuPanel');
    if (action === 'collection') callUi('toggleCollectionPanel');
    if (action === 'skill') callUi('toggleSkillPanel');
    if (action === 'next-day') bus.emit('ui:dayAdvanceRequested', {});
    if (action === 'toggle-left-panel') applyPanelState('left', !panelState.left);
    if (action === 'toggle-right-panel') applyPanelState('right', !panelState.right);
  });
}

export function mountGameShell(): void {
  if (document.querySelector('#homestead-shell')) return;

  const host = document.createElement('div');
  host.id = 'homestead-shell';
  host.innerHTML = `
    <header class="hs-topbar">
      <div class="hs-brand">
        <span class="hs-brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <div>
          <h1>山间小院</h1>
          <p>SHANJIAN HOMESTEAD</p>
        </div>
      </div>
      <div class="hs-day-plaque">
        <span class="hs-season-seal" data-shell="season-seal">芒</span>
        <div>
          <strong data-shell="day">第 1 日</strong>
          <span class="hs-weather-line"><i class="hs-weather-icon" data-shell="weather-icon" aria-hidden="true">☀</i><span data-shell="weather">晴 · 微风</span></span>
        </div>
        <span class="hs-region-chip" data-shell="region">院子</span>
      </div>
      <div class="hs-top-actions">
        <div class="hs-resource">
          <i class="hs-coin-dot" aria-hidden="true"></i>
          <strong data-shell="money">0</strong>
          <small>铜钱</small>
        </div>
        <div class="hs-resource hs-resource-basket">
          <i class="hs-basket-dot" aria-hidden="true"></i>
          <strong data-shell="basket">0/8</strong>
          <small>竹篮</small>
        </div>
        <button type="button" class="hs-text-action" data-shell-action="market">商店</button>
        <button type="button" class="hs-text-action" data-shell-action="skill">技能</button>
        <button type="button" class="hs-text-action hs-text-action--solid" data-shell-action="collection">图鉴</button>
      </div>
      <div class="hs-day-track" aria-hidden="true"><span data-shell="day-progress"></span></div>
      <span class="hs-time-note" data-shell="time-left">芒种 · 新绿</span>
    </header>

    <aside class="hs-panel hs-left-panel" id="hs-left-panel" aria-label="小院状态">
      <section class="hs-section">
        <div class="hs-section-heading">
          <span class="hs-kicker">小院等级</span>
          <span class="hs-level-badge" data-shell="level-badge">Lv. 1</span>
        </div>
        <div class="hs-level-title-row">
          <div>
            <h2 data-shell="level-title">初到山间</h2>
            <p>一方田舍，四季耕作</p>
          </div>
          <span class="hs-level-emblem" aria-hidden="true">耕</span>
        </div>
        <div class="hs-progress"><span data-shell="level-progress"></span></div>
        <p class="hs-note" data-shell="level-note">再积累一些耕种经验</p>
      </section>

      <section class="hs-section hs-quest-section">
        <div class="hs-section-heading">
          <span class="hs-kicker">今日手记</span>
          <span class="hs-ink-mark" aria-hidden="true">记</span>
        </div>
        <h2 data-shell="quest-title">今日委托</h2>
        <p class="hs-quest-copy" data-shell="quest-copy">去告示板看看邻里今天需要什么。</p>
        <div class="hs-progress hs-progress--quest"><span data-shell="quest-progress"></span></div>
        <div class="hs-quest-meta">
          <span data-shell="quest-count">待查看</span>
          <b data-shell="quest-reward">慢慢过一天</b>
        </div>
      </section>

      <section class="hs-section hs-basket-section">
        <div class="hs-section-heading">
          <div>
            <span class="hs-kicker">竹篮清单</span>
            <h2>种子与收成</h2>
          </div>
          <span class="hs-basket-summary" data-shell="basket-summary">0 / 8 格</span>
        </div>
        <div class="hs-crop-list" data-shell="crops"></div>
      </section>
    </aside>

    <div class="hs-center-frame" aria-hidden="true">
      <div class="hs-map-heading">
        <div>
          <i></i>
          <strong>南坡梯田</strong>
          <span>· 山间小院</span>
        </div>
        <div class="hs-legend">
          <span><i class="is-ready"></i>可收获</span>
          <span><i class="is-watered"></i>待浇水</span>
        </div>
      </div>
      <span class="hs-map-corner hs-map-corner--tl"></span>
      <span class="hs-map-corner hs-map-corner--tr"></span>
      <span class="hs-map-corner hs-map-corner--bl"></span>
      <span class="hs-map-corner hs-map-corner--br"></span>
    </div>

    <aside class="hs-panel hs-right-panel" id="hs-right-panel" aria-label="商店与农事记录">
      <section class="hs-shop-teaser">
        <div class="hs-village-scene">
          <span class="hs-village-moon"></span>
          <span class="hs-village-hill hs-village-hill--back"></span>
          <span class="hs-village-hill hs-village-hill--front"></span>
          <span class="hs-village-house"><i></i><b></b></span>
          <span class="hs-scene-label">山下 · 街边货郎</span>
        </div>
        <div class="hs-shop-copy">
          <span class="hs-kicker">远方来客</span>
          <h2>货郎来院里摆摊了</h2>
          <p>货郎收走当季的菜，也带来新的种子。</p>
          <button type="button" class="hs-shop-button" data-shell-action="market">去看看货郎</button>
        </div>
      </section>

      <section class="hs-section">
        <div class="hs-section-heading">
          <div>
            <span class="hs-kicker">今日行价</span>
            <h2>小院行情</h2>
          </div>
          <span class="hs-shop-change">在售</span>
        </div>
        <div class="hs-price-list" data-shell="prices"></div>
      </section>

      <section class="hs-section hs-diary-section">
        <div class="hs-section-heading">
          <div>
            <span class="hs-kicker">农事手记</span>
            <h2>这几日</h2>
          </div>
          <span class="hs-page-count">笺 03</span>
        </div>
        <div class="hs-log-list" data-shell="log"></div>
      </section>
    </aside>

    <button type="button" class="hs-panel-handle hs-panel-handle--left" data-shell-action="toggle-left-panel" aria-controls="hs-left-panel" aria-expanded="true" title="收起左侧小院状态">‹</button>
    <button type="button" class="hs-panel-handle hs-panel-handle--right" data-shell-action="toggle-right-panel" aria-controls="hs-right-panel" aria-expanded="true" title="收起右侧商店与农事">›</button>

    <button type="button" class="hs-next-day" data-shell-action="next-day">
      <span>结束今日</span>
      <small>空格</small>
    </button>
  `;

  document.body.append(host);
  shell = host;
  bindEvents();
  // 先按上次的选择摆好版面，再渲染内容 —— 否则会先闪一下展开态
  applyPanelState('left', panelState.left, false);
  applyPanelState('right', panelState.right, false);
  renderAll();

  window.setInterval(() => {
    renderTopbar();
  }, 500);
}
