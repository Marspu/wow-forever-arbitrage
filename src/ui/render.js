import {
  CHANNEL_META,
  SPEED_META,
  escapeHtml,
  formatCopperHtml,
  formatCopperText,
  formatGoldDecimal,
  formatPercent,
} from '../engine/format.js';
import { formatVendorSpot, getAllVendorItems } from '../engine/vendors.js';

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

/**
 * 为任意可排序表格绑定 Modern Web Guidance 的 command/--sort（带 click 回退）
 * 严格移动已有 <tr> DOM 节点而不重建 tbody
 */
export function wireSortableTable(tableEl, statusEl) {
  if (!tableEl || tableEl.dataset.sortWired) return;
  tableEl.dataset.sortWired = '1';

  const tbody = tableEl.tBodies[0];
  if (!tbody) return;

  const sortBy = (button) => {
    const th = button.closest('th');
    if (!th) return;
    const prev = th.getAttribute('aria-sort');
    const defaultDir = th.dataset.defaultDir || 'descending';
    const direction = prev ? (prev === 'ascending' ? 'descending' : 'ascending') : defaultDir;

    for (const header of tableEl.tHead.rows[0].cells) {
      header.removeAttribute('aria-sort');
    }
    th.setAttribute('aria-sort', direction);

    const colIdx = th.cellIndex;
    const type = th.dataset.type || 'text';
    const factor = direction === 'ascending' ? 1 : -1;

    const rows = [...tbody.rows].map((row) => {
      const cell = row.cells[colIdx];
      const raw = cell?.dataset.value ?? cell?.textContent?.trim() ?? '';
      return { row, val: type === 'number' ? Number(raw) : raw };
    });

    rows.sort((a, b) =>
      factor * (type === 'number' ? a.val - b.val : collator.compare(a.val, b.val))
    );

    const reorder = () => {
      for (const { row } of rows) {
        if (typeof tbody.moveBefore === 'function') {
          tbody.moveBefore(row, null);
        } else {
          tbody.appendChild(row);
        }
      }
    };

    reorder();

    if (statusEl) {
      statusEl.textContent = `已按${button.textContent.trim()}${direction === 'ascending' ? '升序' : '降序'}排列，共 ${rows.length} 条`;
    }
  };

  tableEl.addEventListener('command', (event) => {
    if (event.command === '--sort' && event.source) {
      sortBy(event.source);
    }
  });

  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const btn of tableEl.tHead.querySelectorAll('button[command="--sort"]')) {
      btn.addEventListener('click', () => sortBy(btn));
    }
  }
}

export function renderHeroCards(model, houseData) {
  const { fastestInstant, bestLwCraft, bestSkinning } = model.hero;
  const salt = model.saltShakerDecision;

  // Card 1: 此刻变现最快
  const fastestEl = document.querySelector('#hero-fastest .verdict-body');
  if (fastestInstant) {
    const sp = SPEED_META[fastestInstant.speedKey] || SPEED_META.fast;
    const ch = CHANNEL_META[fastestInstant.channel] || { label: '套利', cls: '' };
    fastestEl.innerHTML = `
      <h2 class="verdict-title">${escapeHtml(fastestInstant.name)}</h2>
      <div class="verdict-kpi">
        <span class="kpi-big">+${formatGoldDecimal(fastestInstant.profit)}</span>
        <span class="badge ${sp.cls}">${sp.tier} · ${sp.label}</span>
        <span class="badge ${ch.cls}">${ch.label}</span>
      </div>
      <p class="verdict-desc">
        本金 ${formatCopperHtml(fastestInstant.cost)} · ROI <strong>${formatPercent(fastestInstant.roi)}</strong> · ${escapeHtml(fastestInstant.subtitle)}
      </p>
      <div class="verdict-actions">
        <button type="button" class="btn btn-primary btn-sm" data-open-detail="${escapeHtml(fastestInstant.id)}">查看操作步骤 &amp; 采购清单</button>
      </div>
    `;
  } else {
    fastestEl.innerHTML = `<p class="verdict-desc">当前筛选条件下暂无满足阈值的机会，可调高本金上限或取消过滤。</p>`;
  }

  // Card 2: 制皮利润 + 71h 筛盐器决策
  const lwEl = document.querySelector('#hero-lw .verdict-body');
  const saltLine = salt
    ? (salt.recommended === 'craft_cured'
        ? `71h筛盐器建议：<strong>做 2×熟化毛皮</strong>（净赚 ${formatCopperHtml(salt.craft2CuredNet)}，比直接卖盐多赚 ${formatCopperHtml(salt.diff)}）`
        : `71h筛盐器建议：<strong>直接卖精炼石中盐</strong>（净赚 ${formatCopperHtml(salt.directSaltNet)}，比做毛皮多赚 ${formatCopperHtml(-salt.diff)}）`)
    : '筛盐器价格待同步';

  if (bestLwCraft) {
    lwEl.innerHTML = `
      <h2 class="verdict-title">${escapeHtml(bestLwCraft.name)}</h2>
      <div class="verdict-kpi">
        <span class="kpi-big">日赚 ~${formatGoldDecimal(bestLwCraft.estDailyProfit)}</span>
        <span class="badge ch-craft">单件 ${formatCopperHtml(bestLwCraft.profit, { signed: true })}</span>
      </div>
      <p class="verdict-desc">${saltLine}</p>
      <div class="verdict-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-open-detail="${escapeHtml(bestLwCraft.id)}">查看配方材料</button>
      </div>
    `;
  } else {
    lwEl.innerHTML = `<p class="verdict-desc">${saltLine}</p>`;
  }

  // Card 3: 60级LR 剥皮 G/h 对照
  const farmEl = document.querySelector('#hero-skinning .verdict-body');
  if (bestSkinning) {
    const topArbDaily = fastestInstant?.estDailyProfit || 0;
    const verdictHint =
      topArbDaily > bestSkinning.rawGph * 1.5
        ? '建议：先花 10 分钟站主城把高ROI套利吃掉，再出门刷皮！'
        : '建议：当前皮革价格坚挺，出门剥皮+回城熟化毛皮综合收益极高。';
    farmEl.innerHTML = `
      <h2 class="verdict-title">${escapeHtml(bestSkinning.name)}</h2>
      <div class="verdict-kpi">
        <span class="kpi-big">${formatGoldDecimal(bestSkinning.rawGph)}/h</span>
        <span class="badge speed-fast">零本金 · 实盘换算</span>
      </div>
      <p class="verdict-desc">${verdictHint}</p>
      <div class="verdict-actions">
        <button type="button" class="btn btn-ghost btn-sm" id="jump-hunter-tab">对比全部 4 条剥皮线 →</button>
      </div>
    `;
  }

  // Snapshot Meta
  const metaEl = document.getElementById('snapshot-meta');
  const liveTag = houseData.liveSyncedAt
    ? ` · 刚刚浏览器直连刷新 (${houseData.liveSyncedAt})`
    : '';
  metaEl.innerHTML = `
    <span class="status-dot" aria-hidden="true"></span>
    <span><strong>${escapeHtml(houseData.label)}</strong> · 快照时间：${escapeHtml(houseData.collected_at || houseData.day)}</span>
    <span>在售挂单：<strong>${(houseData.listings || 0).toLocaleString('zh-CN')}</strong> 条（${(houseData.items_on_sale || 0).toLocaleString('zh-CN')} 种物品）${escapeHtml(liveTag)}</span>
  `;
}

export function renderOpportunityTable({
  mountId,
  tableId,
  caption,
  rows,
  statusEl,
  emptyText = '当前筛选下没有正收益套利机会。',
}) {
  const mount = document.getElementById(mountId);
  if (!mount) return;
  if (!rows || rows.length === 0) {
    mount.innerHTML = `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
    return;
  }

  const bodyHtml = rows
    .map((op) => {
      const sp = SPEED_META[op.speedKey] || SPEED_META.same_day;
      const ch = CHANNEL_META[op.channel] || { label: op.channel, cls: '' };
      const gphText = op.effGph ? `${(op.effGph / 10000).toFixed(op.effGph >= 100000 ? 0 : 1)}G/h` : '—';
      const matsInline = (op.materials && op.materials.length > 0)
        ? `<div class="mat-pills">${op.materials
            .map((m) => {
              const isNpc = m.from === '商人';
              const tag = isNpc ? '🏪NPC' : '🏛️AH';
              const tip = m.buy_where || (isNpc ? '主城商人购买' : '拍卖行购买');
              return `<span class="mat-pill ${isNpc ? 'mat-pill-npc' : ''}" title="${escapeHtml(tip)}">${escapeHtml(m.name)}×${m.count} <em>${formatCopperText(m.unit_price)}</em> <b>${tag}</b></span>`;
            })
            .join('')}</div>`
        : '';
      return `
        <tr>
          <th scope="row">
            <div class="item-cell">
              <span class="item-name">${escapeHtml(op.name)}${op.unstable ? ' <span class="badge badge-warn">价格异动</span>' : ''}${op.lowEfficiency ? ' <span class="badge badge-warn">低于剥皮效率</span>' : ''}</span>
              <span class="item-sub">${escapeHtml(op.subtitle || '')}</span>
              ${matsInline}
            </div>
          </th>
          <td data-value="${ch.label}"><span class="badge ${ch.cls}">${ch.label}</span></td>
          <td data-value="${sp.order}"><span class="badge ${sp.cls}" title="${escapeHtml(sp.note)}">${sp.tier} · ${sp.label}</span></td>
          <td class="num-col" data-value="${op.cost}">${formatCopperHtml(op.cost)}</td>
          <td class="num-col" data-value="${op.profit}"><span class="${op.profit >= 0 ? 'profit-pos' : 'profit-neg'}">${formatCopperHtml(op.profit, { signed: true })}</span></td>
          <td class="num-col" data-value="${op.roi}">${formatPercent(op.roi)}</td>
          <td class="num-col" data-value="${op.effGph || 0}"><span class="${op.lowEfficiency ? 'profit-neg' : ''}">${gphText}</span></td>
          <td class="num-col" data-value="${op.estDailyProfit || 0}">${formatCopperHtml(op.estDailyProfit || 0)}</td>
          <td class="num-col" data-value="${op.speedScore || 0}"><strong>${op.speedScore ?? '—'}</strong></td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm" data-open-detail="${escapeHtml(op.id)}">采购路线</button>
          </td>
        </tr>
      `;
    })
    .join('');

  mount.innerHTML = `
    <div tabindex="0" role="region" aria-labelledby="${tableId}-caption" class="table-wrapper">
      <table id="${tableId}" class="data-table">
        <caption id="${tableId}-caption">${escapeHtml(caption)}（共 ${rows.length} 条，点击列头可排序）</caption>
        <thead>
          <tr>
            <th scope="col" data-type="text" data-default-dir="ascending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">套利标的 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="text" data-default-dir="ascending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">渠道 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="number" data-default-dir="ascending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">变现速度 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="number" data-default-dir="ascending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">单轮本金 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="number" data-default-dir="descending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">税后净利 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="number" data-default-dir="descending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">ROI <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="number" data-default-dir="descending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">操作时薪 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="number" data-default-dir="descending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">预估日赚 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col" data-type="number" data-default-dir="descending" aria-sort="descending">
              <button type="button" commandfor="${tableId}" command="--sort" aria-description="Sortable">极速分 <span class="sort-icon" aria-hidden="true"></span></button>
            </th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    </div>
  `;

  wireSortableTable(document.getElementById(tableId), statusEl);
}

export function renderSaltShakerBanner(salt) {
  const el = document.getElementById('salt-shaker-banner');
  if (!el) return;
  if (!salt) {
    el.innerHTML = '<p class="muted-note">当前快照缺少精炼石中盐或熟化毛皮价格。</p>';
    return;
  }

  const craftWins = salt.recommended === 'craft_cured';
  el.innerHTML = `
    <div>
      <strong>🧂 71小时「筛盐器」CD 实时比价决策（制皮 250+ 必做）</strong>
      <p class="muted-note">
        原料石中盐 ${formatCopperHtml(salt.deeprockSalt)} · 硬甲毛皮 ${formatCopperHtml(salt.ruggedHide)} · 精炼石中盐卖价 ${formatCopperHtml(salt.refinedSaltSell)} · 熟化毛皮卖价 ${formatCopperHtml(salt.curedRuggedSell)}
      </p>
    </div>
    <div class="decision-compare">
      <div class="decision-option ${!craftWins ? 'winner' : ''}">
        <strong>方案A：直接卖精炼石中盐</strong>
        <span>扣5%税净赚：${formatCopperHtml(salt.directSaltNet)}</span>
      </div>
      <div class="decision-option ${craftWins ? 'winner' : ''}">
        <strong>方案B：营火鞣革架做 2×熟化毛皮 ${craftWins ? '✓ 推荐' : ''}</strong>
        <span>扣5%税净赚：${formatCopperHtml(salt.craft2CuredNet)}</span>
      </div>
      <div class="decision-option">
        <strong>折合每日躺赚</strong>
        <span class="profit-pos">${formatCopperHtml(salt.dailyEquivalent)}/天</span>
      </div>
    </div>
  `;
}

export function renderEssenceTable(rows, statusEl) {
  const mount = document.getElementById('essence-table-mount');
  if (!mount) return;
  if (!rows.length) {
    mount.innerHTML = '<div class="empty-state">暂无附魔精华价格数据。</div>';
    return;
  }

  const body = rows
    .map((r) => {
      const m = r.meta;
      return `
        <tr>
          <th scope="row">
            <div class="item-cell">
              <span class="item-name">${escapeHtml(m.tier)}</span>
              <span class="item-sub">${escapeHtml(r.name)}</span>
            </div>
          </th>
          <td class="num-col" data-value="${m.lesserBuy}">${formatCopperHtml(m.lesserBuy)}</td>
          <td class="num-col" data-value="${m.greaterBuy}">${formatCopperHtml(m.greaterBuy)}</td>
          <td class="num-col" data-value="${m.splitProfit}"><span class="${m.splitProfit > 0 ? 'profit-pos' : 'profit-neg'}">${formatCopperHtml(m.splitProfit, { signed: true })}</span></td>
          <td class="num-col" data-value="${m.mergeProfit}"><span class="${m.mergeProfit > 0 ? 'profit-pos' : 'profit-neg'}">${formatCopperHtml(m.mergeProfit, { signed: true })}</span></td>
          <td class="num-col" data-value="${r.roi}">${r.profit > 0 ? `<strong class="profit-pos">${formatPercent(r.roi)}</strong>` : '无套利空间'}</td>
          <td>
            ${r.profit > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-open-detail="${escapeHtml(r.id)}">套利步骤</button>` : '<span class="muted-note">观望</span>'}
          </td>
        </tr>
      `;
    })
    .join('');

  mount.innerHTML = `
    <div tabindex="0" role="region" aria-labelledby="essence-caption" class="table-wrapper">
      <table id="essence-table" class="data-table">
        <caption id="essence-caption">全部 5 档附魔精华双向 3↔1 实时套利扫描（已扣 5% AH 手续费，右键瞬发）</caption>
        <thead>
          <tr>
            <th scope="col">精华档位 / 推荐方向</th>
            <th scope="col" data-type="number"><button type="button" commandfor="essence-table" command="--sort" aria-description="Sortable">次级买价 <span class="sort-icon" aria-hidden="true"></span></button></th>
            <th scope="col" data-type="number"><button type="button" commandfor="essence-table" command="--sort" aria-description="Sortable">强效买价 <span class="sort-icon" aria-hidden="true"></span></button></th>
            <th scope="col" data-type="number"><button type="button" commandfor="essence-table" command="--sort" aria-description="Sortable">1强效→3次级净利 <span class="sort-icon" aria-hidden="true"></span></button></th>
            <th scope="col" data-type="number"><button type="button" commandfor="essence-table" command="--sort" aria-description="Sortable">3次级→1强效净利 <span class="sort-icon" aria-hidden="true"></span></button></th>
            <th scope="col" data-type="number" aria-sort="descending"><button type="button" commandfor="essence-table" command="--sort" aria-description="Sortable">最优ROI <span class="sort-icon" aria-hidden="true"></span></button></th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  `;
  wireSortableTable(document.getElementById('essence-table'), statusEl);
}

export function renderSkinningAndAlerts(model, houseData) {
  const cardsEl = document.getElementById('skinning-cards-mount');
  cardsEl.innerHTML = model.skinningRoutes
    .map((r, idx) => {
      const dropsHtml = r.drops
        .map(
          (d) =>
            `<li><span>${escapeHtml(d.name)} ×${d.qtyPerHour}/h</span><span>${formatCopperHtml(d.unit)}/张</span></li>`
        )
        .join('');
      return `
        <article class="route-card">
          <div class="route-header">
            <h3>${idx === 0 ? '🏆 ' : ''}${escapeHtml(r.name)}</h3>
            <span class="badge speed-fast">${formatGoldDecimal(r.rawGph)}/h</span>
          </div>
          <div class="muted-note">${escapeHtml(r.zone)} · ${escapeHtml(r.difficulty)}</div>
          <ul class="route-drops">${dropsHtml}</ul>
          ${
            r.tanningBonus > 0
              ? `<div class="muted-note">若自产硬甲毛皮顺手鞣革熟化：可提至 <strong class="profit-pos">${formatGoldDecimal(r.withTanningGph)}/h</strong></div>`
              : ''
          }
          <p class="route-tip">${escapeHtml(r.tip)}</p>
        </article>
      `;
    })
    .join('');

  const spikeEl = document.getElementById('spike-list-mount');
  const spikes = houseData.price_spike || [];
  spikeEl.innerHTML = spikes.length
    ? `<ul class="compact-list">${spikes
        .slice(0, 10)
        .map(
          (s) => `
          <li>
            <div>
              <strong><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.name)}</a></strong>
              <div class="item-sub">日销 ${s.sold_per_day ?? '—'} · 参考价 ${formatCopperHtml(s.reference)}</div>
            </div>
            <div class="num-col">
              <span class="profit-pos">${formatCopperHtml(s.lowest_now || s.guidance)}</span>
              <div class="item-sub">高出参考 ${formatPercent(s.above_reference, { signed: true })}</div>
            </div>
          </li>
        `
        )
        .join('')}</ul>`
    : '<p class="muted-note">今日暂无显著冲高标的。</p>';

  const fallEl = document.getElementById('falling-list-mount');
  const falls = houseData.still_falling || [];
  fallEl.innerHTML = falls.length
    ? `<ul class="compact-list">${falls
        .slice(0, 10)
        .map(
          (f) => `
          <li>
            <div>
              <strong><a href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(f.name)}</a></strong>
              <div class="item-sub">在售份额 ${formatPercent(f.quantity_change_1d, { signed: true })} · 日销 ${f.sold_per_day ?? '—'}</div>
            </div>
            <div class="num-col">
              <span class="profit-neg">${formatCopperHtml(f.guidance)}</span>
              <div class="item-sub">单件跌 ${formatCopperHtml(f.fell_each)}</div>
            </div>
          </li>
        `
        )
        .join('')}</ul>`
    : '<p class="muted-note">今日暂无显著阴跌标的。</p>';

  const insightsEl = document.getElementById('market-insights-list');
  insightsEl.innerHTML = (houseData.insights || [])
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join('');
}

export function renderPriceEditor(houseData, overrides) {
  const mount = document.getElementById('price-editor-mount');
  if (!mount) return;

  const items = Object.values(houseData.tracked_prices || {}).sort((a, b) => (b.listings || 0) - (a.listings || 0));
  const rowsHtml = items
    .map((it) => {
      const hasOv = overrides[it.id] !== undefined && overrides[it.id] !== null;
      const effectiveCopper = hasOv ? overrides[it.id] : (it.min_now ?? it.guidance ?? 0);
      const goldVal = (effectiveCopper / 10000).toFixed(4).replace(/\.?0+$/, '');
      return `
        <tr>
          <th scope="row">
            <div class="item-cell">
              <span class="item-name">${escapeHtml(it.name)}</span>
              <span class="item-sub">ID ${it.id} · 挂单 ${it.listings} · 在售 ${it.quantity}</span>
            </div>
          </th>
          <td class="num-col">${formatCopperHtml(it.min_now)}</td>
          <td class="num-col">${formatCopperHtml(it.q1)}</td>
          <td class="num-col">${formatCopperHtml(it.guidance)}</td>
          <td>
            <input
              type="number"
              step="0.01"
              min="0"
              class="price-edit-input ${hasOv ? 'overridden' : ''}"
              data-price-item-id="${it.id}"
              value="${goldVal}"
              aria-label="${escapeHtml(it.name)}自定义单价（金）"
            /> G
          </td>
        </tr>
      `;
    })
    .join('');

  const faction = houseData.key?.includes('horde') ? '部落' : '联盟';
  const priorityIds = new Set([4289, 2320, 2321, 4291, 8343, 14341, 2324, 2325, 2605, 4340, 6260, 6261, 2604, 4341, 4342, 10290]);
  const vendorList = getAllVendorItems().sort((a, b) => {
    const pa = priorityIds.has(a.id) ? 0 : 1;
    const pb = priorityIds.has(b.id) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return a.base_price - b.base_price;
  });

  const vendorRowsHtml = vendorList
    .map((v) => {
      const spot = formatVendorSpot(v, faction);
      return `
        <tr>
          <th scope="row">
            <div class="item-cell">
              <span class="item-name">${escapeHtml(v.name)}${priorityIds.has(v.id) ? ' <span class="badge ch-tanning">制皮常用</span>' : ''}</span>
              <span class="item-sub">ID ${v.id} · 全艾泽拉斯约 ${v.vendor_count} 个常驻商人</span>
            </div>
          </th>
          <td class="num-col">${formatCopperHtml(v.base_price)}</td>
          <td class="num-col"><span class="profit-pos">${formatCopperHtml(v.honored_price)}</span></td>
          <td>${escapeHtml(spot)}</td>
        </tr>
      `;
    })
    .join('');

  mount.innerHTML = `
    <div tabindex="0" role="region" aria-labelledby="price-editor-caption" class="table-wrapper">
      <table class="data-table">
        <caption id="price-editor-caption">拍卖行核心材料实时价（剥皮、制皮、盐、附魔精华）</caption>
        <thead>
          <tr>
            <th scope="col">物品</th>
            <th scope="col">快照最低价</th>
            <th scope="col">Q1 下四分位</th>
            <th scope="col">中位指导价</th>
            <th scope="col">临时覆盖价（输入即重算）</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <h2 class="section-title section-gap">🏪 常驻 NPC 商人固定成本价 &amp; ${faction}主城购买点（共 ${vendorList.length} 种，已内置进引擎自动比价）</h2>
    <div tabindex="0" role="region" aria-labelledby="vendor-catalog-caption" class="table-wrapper">
      <table class="data-table">
        <caption id="vendor-catalog-caption">客户端 1.60.1 常驻不限量商业材料固定价（拍卖行高于此价时，引擎自动切去 NPC 买）</caption>
        <thead>
          <tr>
            <th scope="col">材料名称</th>
            <th scope="col">NPC 原价</th>
            <th scope="col">尊敬 9 折价</th>
            <th scope="col">${faction}推荐购买 NPC 与坐标</th>
          </tr>
        </thead>
        <tbody>${vendorRowsHtml}</tbody>
      </table>
    </div>
  `;
}

export function renderDetailModal(op) {
  const ch = CHANNEL_META[op.channel] || { label: '套利', cls: '' };
  const sp = SPEED_META[op.speedKey] || SPEED_META.same_day;

  const badge = document.getElementById('detail-channel-badge');
  badge.className = `badge ${ch.cls}`;
  badge.textContent = `${ch.label} · ${sp.tier} ${sp.label}`;

  document.getElementById('detail-dialog-title').textContent = op.name;
  document.getElementById('detail-external-link').href = op.url || 'https://wuxianwow.com/ah';

  let npcSubtotal = 0;
  let ahSubtotal = 0;
  for (const m of op.materials || []) {
    const sub = (m.unit_price || 0) * (m.count || 1);
    if (m.from === '商人') npcSubtotal += sub;
    else ahSubtotal += sub;
  }

  const matsRows = (op.materials || [])
    .map((m) => {
      const isNpc = m.from === '商人';
      const compareLine = m.compare_note ? `<div class="item-sub">${escapeHtml(m.compare_note)}</div>` : '';
      return `
      <tr>
        <th scope="row">${escapeHtml(m.name)}</th>
        <td class="num-col">×${m.count}</td>
        <td><span class="badge ${isNpc ? 'speed-instant' : 'ch-craft'}">${isNpc ? '🏪 找NPC买' : '🏛️ 拍卖行买'}</span></td>
        <td>
          <div>${escapeHtml(m.buy_where || (isNpc ? '主城制皮/杂货商' : '拍卖行收购'))}</div>
          ${compareLine}
        </td>
        <td class="num-col">${formatCopperHtml(m.unit_price)}</td>
        <td class="num-col">${formatCopperHtml((m.unit_price || 0) * (m.count || 1))}</td>
      </tr>
    `;
    })
    .join('');

  document.getElementById('detail-dialog-body').innerHTML = `
    <div class="dialog-kpi-row">
      <div class="dialog-kpi">
        <span>单轮总成本</span>
        <strong>${formatCopperHtml(op.cost)}</strong>
      </div>
      <div class="dialog-kpi">
        <span>🏪 NPC 商人花费</span>
        <strong>${formatCopperHtml(npcSubtotal)}</strong>
      </div>
      <div class="dialog-kpi">
        <span>🏛️ 拍卖行花费</span>
        <strong>${formatCopperHtml(ahSubtotal)}</strong>
      </div>
      <div class="dialog-kpi">
        <span>税后净利润 (${formatPercent(op.roi)})</span>
        <strong class="${op.profit >= 0 ? 'profit-pos' : 'profit-neg'}">${formatCopperHtml(op.profit, { signed: true })}</strong>
      </div>
    </div>

    <p class="muted-note">${escapeHtml(op.note || '')}</p>

    <div>
      <h2 class="section-title">完整材料价格 &amp; 购买地点路线</h2>
      <div tabindex="0" role="region" aria-label="原料采购路线明细" class="table-wrapper">
        <table class="data-table" style="min-inline-size: 620px;">
          <thead>
            <tr>
              <th scope="col">材料</th>
              <th scope="col">数量</th>
              <th scope="col">最优渠道</th>
              <th scope="col">去哪买（主城 NPC 坐标 / AH / 自剥）</th>
              <th scope="col">单价</th>
              <th scope="col">小计</th>
            </tr>
          </thead>
          <tbody>${matsRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

export function formatSummaryForToast(op) {
  return `已复制「${op.name}」清单（净利 ${formatCopperText(op.profit)}）`;
}
