import { buildArbitrageModel } from './engine/arbitrage.js';
import { formatCopperText } from './engine/format.js';
import { fetchLiveHouseSnapshot } from './engine/liveSync.js';
import { buildAuctionatorImportString, buildReadableChecklist } from './engine/shoppingList.js';
import {
  formatSummaryForToast,
  renderDetailModal,
  renderEssenceTable,
  renderHeroCards,
  renderOpportunityTable,
  renderPriceEditor,
  renderSaltShakerBanner,
  renderSkinningAndAlerts,
} from './ui/render.js';

const HOUSE_LABELS = {
  'normal-alliance': '普通 · 联盟（联盟 PvE）',
  'normal-horde': '普通 · 部落（部落 PvE）',
  'pvp-alliance': 'PvP · 联盟',
  'pvp-horde': 'PvP · 部落',
};

const state = {
  snapshot: null,
  houseKey: localStorage.getItem('wf_house') || 'normal-alliance',
  sellMode: localStorage.getItem('wf_sell_mode') || 'conservative',
  maxCapitalGold: Number(localStorage.getItem('wf_max_cap') || 500),
  hideUnstable: localStorage.getItem('wf_hide_unstable') !== 'false',
  hideLowEff: localStorage.getItem('wf_hide_low_eff') !== 'false',
  repDiscount: localStorage.getItem('wf_rep_discount') !== 'false',
  speedFilter: 'all',
  searchFastest: '',
  searchLw: '',
  overridesByHouse: JSON.parse(localStorage.getItem('wf_overrides') || '{}'),
  model: null,
  activeDetailOp: null,
};

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

function getOverrides() {
  return state.overridesByHouse[state.houseKey] || {};
}

function saveOverrides() {
  localStorage.setItem('wf_overrides', JSON.stringify(state.overridesByHouse));
}

function getHouseData() {
  return state.snapshot?.houses?.[state.houseKey] || null;
}

function recomputeAndRender() {
  const houseData = getHouseData();
  if (!houseData) return;

  const model = buildArbitrageModel(houseData, getOverrides(), {
    sellMode: state.sellMode,
    maxCapitalGold: state.maxCapitalGold,
    hideUnstable: state.hideUnstable,
    hideLowEff: state.hideLowEff,
    repDiscount: state.repDiscount,
  });
  state.model = model;

  const statusEl = document.getElementById('sr-status');

  // 1. Hero Cards
  renderHeroCards(model, houseData);

  // 2. Tab 1: 极速套利总榜
  const qFast = state.searchFastest.trim().toLowerCase();
  const fastestRows = model.opportunities.filter((op) => {
    if (state.speedFilter !== 'all' && op.speedKey !== state.speedFilter) return false;
    if (qFast) {
      const hay = `${op.name} ${op.subtitle} ${(op.materials || []).map((m) => m.name).join(' ')}`.toLowerCase();
      if (!hay.includes(qFast)) return false;
    }
    return true;
  });
  document.getElementById('count-fastest').textContent = String(model.opportunities.length);
  renderOpportunityTable({
    mountId: 'fastest-table-mount',
    tableId: 'table-fastest',
    caption: '按「变现速度 × 操作时薪 × ROI」综合排序的全渠道极速套利榜',
    rows: fastestRows,
    statusEl,
  });

  // 3. Tab 2: 制皮专场
  renderSaltShakerBanner(model.saltShakerDecision);
  const tanningAndStitch = [...model.tanningRows, ...model.stitchRows].sort((a, b) => b.roi - a.roi);
  renderOpportunityTable({
    mountId: 'tanning-table-mount',
    tableId: 'table-tanning',
    caption: '无 CD 鞣革熟化毛皮与皮革逐级合成实时套利表（含负利润对照，方便判断时机）',
    rows: tanningAndStitch,
    statusEl,
  });

  const qLw = state.searchLw.trim().toLowerCase();
  const lwRows = model.lwCrafts
    .filter((r) => {
      if (state.hideUnstable && r.unstable) return false;
      if (state.hideLowEff && r.lowEfficiency) return false;
      if (r.cost > state.maxCapitalGold * 10000) return false;
      if (qLw) {
        const hay = `${r.name} ${(r.materials || []).map((m) => m.name).join(' ')}`.toLowerCase();
        if (!hay.includes(qLw)) return false;
      }
      return true;
    })
    .sort((a, b) => (b.estDailyProfit || 0) - (a.estDailyProfit || 0));
  document.getElementById('count-lw').textContent = String(lwRows.length);
  renderOpportunityTable({
    mountId: 'lw-craft-table-mount',
    tableId: 'table-lw-craft',
    caption: '60级制皮盈利配方排行（已扣5%手续费）',
    rows: lwRows,
    statusEl,
  });

  // 4. Tab 3: 秒变现快钱
  renderEssenceTable(model.essenceRows, statusEl);
  const vendorRows = state.hideLowEff
    ? (model.allVendorOps || []).filter((o) => !o.lowEfficiency)
    : (model.allVendorOps || []);
  renderOpportunityTable({
    mountId: 'vendor-table-mount',
    tableId: 'table-vendor',
    caption: '扫货卖 NPC 与制皮直卖 NPC 商店（已自动剔除读条慢、时薪低于出门剥皮的低效单）',
    rows: vendorRows,
    statusEl,
    emptyText: '当前大区暂无高时薪（高于出门剥皮）的卖店套利单——读条几小时赚几金的苦力单已被默认过滤，建议优先看附魔精华3↔1、筛盐/熟化或高利润制皮装备。',
  });
  const flipRows = state.hideLowEff
    ? model.flips.filter((f) => !f.lowEfficiency)
    : model.flips;
  renderOpportunityTable({
    mountId: 'flip-table-mount',
    tableId: 'table-flip',
    caption: '拍卖行异常低价单捡漏转手',
    rows: flipRows,
    statusEl,
    emptyText: '当前快照暂无高性价比低价捡漏单。',
  });
  const instantCount =
    vendorRows.length +
    model.essenceRows.filter((e) => e.profit > 0 && (!state.hideLowEff || !e.lowEfficiency)).length +
    flipRows.length;
  document.getElementById('count-instant').textContent = String(instantCount);

  // 5. Tab 4: 60级LR 剥皮 & 预警
  renderSkinningAndAlerts(model, houseData);

  // 6. Tab 5: 现价微调
  renderPriceEditor(houseData, getOverrides());

  // 绑定英雄卡里的跳转按钮
  const jumpBtn = document.getElementById('jump-hunter-tab');
  if (jumpBtn) {
    jumpBtn.addEventListener('click', () => activateTab('tab-hunter'));
  }
}

function findOpportunityById(id) {
  if (!state.model) return null;
  const pools = [
    state.model.opportunities,
    state.model.allVendorOps || [],
    state.model.tanningRows,
    state.model.essenceRows,
    state.model.stitchRows,
    state.model.lwCrafts,
    state.model.flips,
  ];
  for (const pool of pools) {
    const found = pool.find((item) => item.id === id);
    if (found) return found;
  }
  return null;
}

function activateTab(tabId) {
  const tabs = [...document.querySelectorAll('.tablist [role="tab"]')];
  const selected = document.getElementById(tabId);
  if (!selected) return;

  for (const tab of tabs) {
    const isSel = tab === selected;
    tab.setAttribute('aria-selected', String(isSel));
    tab.toggleAttribute('focusgroupstart', isSel);
    const panelId = tab.id.replace('tab-', 'panel-');
    const panel = document.getElementById(panelId);
    if (panel) {
      if (isSel) {
        panel.removeAttribute('hidden');
        panel.setAttribute('tabindex', '0');
      } else {
        panel.setAttribute('hidden', 'until-found');
        panel.removeAttribute('tabindex');
      }
    }
  }
  selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function setupTabs() {
  const tablist = document.querySelector('.tablist');
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];

  tablist.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) activateTab(tab.id);
  });

  // 键盘左右键切换（兼容未原生支持 focusgroup 的浏览器）
  tablist.addEventListener('keydown', (e) => {
    const idx = tabs.indexOf(document.activeElement);
    if (idx === -1) return;
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = tabs.length - 1;
    if (next !== -1) {
      e.preventDefault();
      tabs[next].focus();
      activateTab(tabs[next].id);
    }
  });

  // hidden="until-found" 浏览器查找命中时自动切到对应标签页
  for (const panel of document.querySelectorAll('[role="tabpanel"]')) {
    panel.addEventListener('beforematch', () => {
      const tabId = panel.id.replace('panel-', 'tab-');
      activateTab(tabId);
    });
  }
}

function setupDialog() {
  const dialog = document.getElementById('detail-dialog');

  // closedby="any" 的 Safari/旧版浏览器回退
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    });
  }

  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-detail]');
    if (!btn) return;
    const op = findOpportunityById(btn.dataset.openDetail);
    if (!op) return;
    state.activeDetailOp = op;
    renderDetailModal(op);
    dialog.showModal();
  });

  document.getElementById('copy-auctionator-btn').addEventListener('click', async () => {
    const op = state.activeDetailOp;
    if (!op) return;
    const str = buildAuctionatorImportString(`套利-${op.productName || op.name}`, op.materials);
    if (!str) {
      showToast('该机会所需材料均在 NPC 商人处购买，无需 Auctionator 拍卖行清单。');
      return;
    }
    try {
      await navigator.clipboard.writeText(str);
      showToast(formatSummaryForToast(op));
    } catch {
      prompt('复制下方 Auctionator 导入字符串：', str);
    }
  });

  document.getElementById('copy-text-btn').addEventListener('click', async () => {
    const op = state.activeDetailOp;
    if (!op) return;
    const text = buildReadableChecklist(op, formatCopperText);
    try {
      await navigator.clipboard.writeText(text);
      showToast('已复制纯文本采购清单');
    } catch {
      prompt('复制下方清单：', text);
    }
  });
}

function setupTheme() {
  const saved = localStorage.getItem('wf_theme');
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
  document.getElementById('theme-btn').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isCurrentlyDark = current ? current === 'dark' : prefersDark;
    const next = isCurrentlyDark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('wf_theme', next);
  });
}

function setupControls() {
  const houseSelect = document.getElementById('house-select');
  houseSelect.value = state.houseKey;
  houseSelect.addEventListener('change', () => {
    state.houseKey = houseSelect.value;
    localStorage.setItem('wf_house', state.houseKey);
    recomputeAndRender();
  });

  const sellMode = document.getElementById('sell-mode');
  sellMode.value = state.sellMode;
  sellMode.addEventListener('change', () => {
    state.sellMode = sellMode.value;
    localStorage.setItem('wf_sell_mode', state.sellMode);
    recomputeAndRender();
  });

  const maxCap = document.getElementById('max-capital');
  maxCap.value = String(state.maxCapitalGold);
  maxCap.addEventListener('input', () => {
    const v = Number(maxCap.value);
    if (!Number.isNaN(v) && v > 0) {
      state.maxCapitalGold = v;
      localStorage.setItem('wf_max_cap', String(v));
      recomputeAndRender();
    }
  });

  const hideUnstable = document.getElementById('hide-unstable');
  hideUnstable.checked = state.hideUnstable;
  hideUnstable.addEventListener('change', () => {
    state.hideUnstable = hideUnstable.checked;
    localStorage.setItem('wf_hide_unstable', String(state.hideUnstable));
    recomputeAndRender();
  });

  const hideLowEff = document.getElementById('hide-low-eff');
  if (hideLowEff) {
    hideLowEff.checked = state.hideLowEff;
    hideLowEff.addEventListener('change', () => {
      state.hideLowEff = hideLowEff.checked;
      localStorage.setItem('wf_hide_low_eff', String(state.hideLowEff));
      recomputeAndRender();
    });
  }

  const repDiscount = document.getElementById('rep-discount');
  repDiscount.checked = state.repDiscount;
  repDiscount.addEventListener('change', () => {
    state.repDiscount = repDiscount.checked;
    localStorage.setItem('wf_rep_discount', String(state.repDiscount));
    recomputeAndRender();
  });

  // Speed filter chips
  document.querySelectorAll('[data-speed-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-speed-filter]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.speedFilter = btn.dataset.speedFilter;
      recomputeAndRender();
    });
  });

  // Search inputs
  document.getElementById('search-fastest').addEventListener('input', (e) => {
    state.searchFastest = e.target.value;
    recomputeAndRender();
  });
  document.getElementById('search-lw').addEventListener('input', (e) => {
    state.searchLw = e.target.value;
    recomputeAndRender();
  });

  // Price override inline edits
  document.getElementById('price-editor-mount').addEventListener('change', (e) => {
    const input = e.target.closest('[data-price-item-id]');
    if (!input) return;
    const id = Number(input.dataset.priceItemId);
    const goldVal = Number(input.value);
    if (!Number.isNaN(goldVal) && goldVal >= 0) {
      if (!state.overridesByHouse[state.houseKey]) state.overridesByHouse[state.houseKey] = {};
      state.overridesByHouse[state.houseKey][id] = Math.round(goldVal * 10000);
      saveOverrides();
      recomputeAndRender();
      showToast('已更新本地覆盖价并实时重算全站套利');
    }
  });

  document.getElementById('reset-overrides-btn').addEventListener('click', () => {
    delete state.overridesByHouse[state.houseKey];
    saveOverrides();
    recomputeAndRender();
    showToast('已恢复为国服快照基准价');
  });

  // 免开游戏一键直连无限图鉴实时刷新
  const syncBtn = document.getElementById('sync-btn');
  const syncBtnText = document.getElementById('sync-btn-text');
  syncBtn.addEventListener('click', async () => {
    syncBtn.disabled = true;
    syncBtnText.textContent = '正在直连国服数据…';
    try {
      const label = HOUSE_LABELS[state.houseKey] || state.houseKey;
      const fresh = await fetchLiveHouseSnapshot(state.houseKey, label);
      state.snapshot.houses[state.houseKey] = fresh;
      recomputeAndRender();
      showToast(`已同步「${label}」最新行情（${fresh.collected_at}）`);
    } catch (err) {
      console.error(err);
      showToast(`直连同步失败：${err.message || '请稍后重试'}`);
    } finally {
      syncBtn.disabled = false;
      syncBtnText.textContent = '免开游戏拉取最新价';
    }
  });
}

async function init() {
  setupTheme();
  setupTabs();
  setupDialog();
  setupControls();

  try {
    const res = await fetch('./data/snapshot.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.snapshot = await res.json();
    recomputeAndRender();
  } catch (err) {
    console.error(err);
    document.getElementById('snapshot-meta').textContent = `加载本地快照失败：${err.message}，请点击右上角“免开游戏拉取最新价”。`;
  }
}

init();
