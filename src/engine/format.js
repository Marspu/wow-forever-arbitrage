export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function splitCopper(copper) {
  const rounded = Math.round(Number(copper) || 0);
  const neg = rounded < 0;
  const abs = Math.abs(rounded);
  const g = Math.floor(abs / 10000);
  const s = Math.floor((abs % 10000) / 100);
  const c = abs % 100;
  return { neg, g, s, c };
}

export function formatCopperText(copper) {
  const { neg, g, s, c } = splitCopper(copper);
  const parts = [];
  if (g > 0) parts.push(`${g.toLocaleString('zh-CN')}金`);
  if (s > 0 || (g > 0 && c > 0)) parts.push(`${s}银`);
  if (c > 0 || parts.length === 0) parts.push(`${c}铜`);
  return (neg ? '-' : '') + parts.join(' ');
}

export function formatCopperHtml(copper, { signed = false } = {}) {
  const { neg, g, s, c } = splitCopper(copper);
  const sign = neg ? '−' : (signed && copper > 0 ? '+' : '');
  const segs = [];
  if (g > 0) {
    segs.push(`<span class="coin coin-g">${g.toLocaleString('zh-CN')}<abbr title="金">金</abbr></span>`);
  }
  if (s > 0 || (g > 0 && c > 0)) {
    segs.push(`<span class="coin coin-s">${s}<abbr title="银">银</abbr></span>`);
  }
  if (c > 0 || segs.length === 0) {
    segs.push(`<span class="coin coin-c">${c}<abbr title="铜">铜</abbr></span>`);
  }
  return `<span class="money">${sign ? `<span class="money-sign">${sign}</span>` : ''}${segs.join(' ')}</span>`;
}

export function formatPercent(ratio, { signed = false } = {}) {
  if (ratio === null || ratio === undefined || Number.isNaN(Number(ratio))) return '—';
  const pct = Number(ratio) * 100;
  const sign = signed && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(pct >= 100 ? 0 : 1)}%`;
}

export function formatGoldDecimal(copper) {
  const g = (Number(copper) || 0) / 10000;
  return `${g.toFixed(g >= 10 ? 1 : 2)}G`;
}

export const SPEED_META = {
  instant: { label: '秒变现', tier: 'S+', order: 1, cls: 'speed-instant', note: '耗时极短、直接变现或瞬发，高时薪无压价' },
  fast: { label: '极快 (<1h)', tier: 'S', order: 2, cls: 'speed-fast', note: '大宗高换手材料/板条箱刚需，同价LIFO极快出货' },
  same_day: { label: '当日周转', tier: 'A', order: 3, cls: 'speed-day', note: '日成交稳定，晚盘19:30-22:00团本前易成交' },
  swing: { label: '1-3日波段', tier: 'B', order: 4, cls: 'speed-swing', note: '高单笔利润装备/慢销品，适合挂单慢卖' },
  slow: { label: '低效/慢搓', tier: 'D', order: 5, cls: 'badge-warn', note: '有效时薪低于出门剥皮或ROI过低，不建议花时间做' },
};

export const CHANNEL_META = {
  vendor_flip: { label: '捡漏卖NPC', short: '卖店', cls: 'ch-vendor' },
  lw_vendor: { label: '制皮卖NPC', short: '制皮卖店', cls: 'ch-vendor' },
  tanning: { label: '鞣革/熟化', short: '熟化', cls: 'ch-tanning' },
  essence: { label: '精华3↔1', short: '精华秒转', cls: 'ch-essence' },
  stitching: { label: '皮革合成', short: '合成皮', cls: 'ch-stitch' },
  lw_craft: { label: '制皮成品', short: '制皮做卖', cls: 'ch-craft' },
  ah_flip: { label: 'AH低价转手', short: '捡漏转手', cls: 'ch-flip' },
};
