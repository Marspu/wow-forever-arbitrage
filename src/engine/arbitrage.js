import { enrichMaterial } from './vendors.js';

const AH_CUT = 0.05;
const NET_FACTOR = 1 - AH_CUT;

function parseCopperText(str) {
  if (typeof str === 'number') return str;
  const s = String(str || '');
  let total = 0;
  const g = s.match(/(\d+)\s*金/);
  const sv = s.match(/(\d+)\s*银/);
  const c = s.match(/(\d+)\s*铜/);
  if (g) total += Number(g[1]) * 10000;
  if (sv) total += Number(sv[1]) * 100;
  if (c) total += Number(c[1]);
  return total;
}

function normalizeMaterials(raw, nameToId = {}) {
  if (Array.isArray(raw)) {
    return raw.map((m) => ({
      item_id: m.item_id ?? nameToId[m.name] ?? null,
      name: m.name || '',
      count: Number(m.count) || 1,
      unit_price: Math.round(Number(m.unit_price) || 0),
      from: m.from || 'AH',
    }));
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[、,，]/)
      .map((seg) => seg.trim())
      .filter(Boolean)
      .map((seg) => {
        const isVendor = seg.includes('商人');
        const cleaned = seg.replace(/（[^）]*）|\([^)]*\)/g, '').trim();
        const [left, pricePart] = cleaned.split('@');
        const m = (left || '').trim().match(/^(.+?)\s*[×xX*]\s*(\d+)$/);
        const name = m ? m[1].trim() : (left || '').trim();
        const count = m ? Number(m[2]) : 1;
        const unit_price = pricePart ? parseCopperText(pricePart) : 0;
        return {
          item_id: nameToId[name] ?? null,
          name,
          count,
          unit_price,
          from: isVendor ? '商人' : 'AH',
        };
      });
  }
  return [];
}

// 价格获取 helper：支持用户手动微调覆盖
export function getItemPrice(houseData, overrides, itemId, mode = 'min_now') {
  if (overrides && overrides[itemId] !== undefined && overrides[itemId] !== null) {
    return Number(overrides[itemId]);
  }
  const p = houseData?.tracked_prices?.[itemId];
  if (!p) return null;
  if (mode === 'min_now') return p.min_now ?? p.min ?? p.guidance ?? null;
  if (mode === 'q1') return p.q1 ?? p.guidance ?? p.min_now ?? null;
  if (mode === 'guidance') return p.guidance ?? p.q1 ?? p.min_now ?? null;
  return p.guidance ?? p.min_now ?? null;
}

// 1. 鞣革架 & 熟化毛皮无 CD 套利 + 71h 筛盐器决策
export function computeTanningArbitrage(houseData, overrides = {}, options = {}) {
  const repDiscount = options.repDiscount ? 0.9 : 1.0;
  const sellMode = options.sellMode || 'conservative'; // 'conservative' uses min(min_now, q1, guidance), 'guidance' uses guidance

  const buy = (id) => getItemPrice(houseData, overrides, id, 'min_now');
  const sell = (id) => {
    const pMin = getItemPrice(houseData, overrides, id, 'min_now');
    const pQ1 = getItemPrice(houseData, overrides, id, 'q1');
    const pGuide = getItemPrice(houseData, overrides, id, 'guidance');
    if (sellMode === 'guidance') return pGuide ?? pQ1 ?? pMin;
    const vals = [pMin, pQ1, pGuide].filter((v) => v !== null && v > 0);
    return vals.length ? Math.min(...vals) : null;
  };
  const info = (id) => houseData?.tracked_prices?.[id] || {};

  const saltNpc = Math.round(50 * repDiscount); // NPC 售「盐」50 铜（友善/尊敬 9 折 45 铜）
  const deeprockSalt = buy(8150);
  const refinedSaltBuy = buy(15409);
  const refinedSaltSell = sell(15409);
  const ruggedHide = buy(8171);
  const curedRuggedSell = sell(15407);

  // 71h 筛盐器 CD 决策模型
  let saltShakerDecision = null;
  if (deeprockSalt !== null && refinedSaltSell !== null && ruggedHide !== null && curedRuggedSell !== null) {
    const directSaltNet = Math.round(refinedSaltSell * NET_FACTOR - deeprockSalt);
    const craft2CuredNet = Math.round(curedRuggedSell * 2 * NET_FACTOR - deeprockSalt - ruggedHide);
    const diff = craft2CuredNet - directSaltNet;
    saltShakerDecision = {
      deeprockSalt,
      refinedSaltBuy,
      refinedSaltSell,
      ruggedHide,
      curedRuggedSell,
      directSaltNet,
      craft2CuredNet,
      diff,
      recommended: diff > 0 ? 'craft_cured' : 'sell_salt',
      bestProfit: Math.max(directSaltNet, craft2CuredNet),
      dailyEquivalent: Math.round((Math.max(directSaltNet, craft2CuredNet) / 71) * 24),
    };
  }

  // 无 CD 熟化毛皮套利公式表
  const recipes = [
    {
      id: 'tanning-cured-rugged',
      name: '鞣革架：精炼石中盐 → 2×熟化毛皮',
      tag: '无CD核心套利',
      note: '《无限》营火+鞣革架 1精炼石中盐+1硬甲毛皮→2熟化毛皮，团本42套新制皮装刚需，周转极快',
      productId: 15407,
      productName: '熟化毛皮',
      made: 2,
      speedKey: 'fast',
      estBatchPerDay: 20,
      materials: [
        { item_id: 15409, name: '精炼石中盐', count: 1, unit_price: refinedSaltBuy, from: 'AH' },
        { item_id: 8171, name: '硬甲毛皮', count: 1, unit_price: ruggedHide, from: 'AH' },
      ],
    },
    {
      id: 'tanning-cured-heavy',
      name: '熟化重毛皮（板条箱刚需）',
      tag: '贸易局板条箱',
      note: '「遭劫的板条箱：高级布料」全服最低成本装填材料，消耗量巨大',
      productId: 4236,
      productName: '熟化重毛皮',
      made: 1,
      speedKey: 'fast',
      estBatchPerDay: 60,
      materials: [
        { item_id: 4235, name: '重毛皮', count: 1, unit_price: buy(4235), from: 'AH' },
        { item_id: 4289, name: '盐', count: 3, unit_price: saltNpc, from: '商人' },
      ],
    },
    {
      id: 'tanning-cured-thick',
      name: '熟化厚毛皮（大师板条箱刚需）',
      tag: '贸易局板条箱',
      note: '「遭劫的板条箱：大师级布料」全服最低成本装填材料，每天大量消耗',
      productId: 8172,
      productName: '熟化厚毛皮',
      made: 1,
      speedKey: 'fast',
      estBatchPerDay: 50,
      materials: [
        { item_id: 8169, name: '厚毛皮', count: 1, unit_price: buy(8169), from: 'AH' },
        { item_id: 8150, name: '石中盐', count: 1, unit_price: deeprockSalt, from: 'AH' },
      ],
    },
    {
      id: 'tanning-cured-medium',
      name: '熟化中毛皮',
      tag: '冲级/任务刚需',
      note: '制皮100-175冲级刚需，成本极低，注意挂24h保证金极低',
      productId: 4233,
      productName: '熟化中毛皮',
      made: 1,
      speedKey: 'same_day',
      estBatchPerDay: 40,
      materials: [
        { item_id: 4232, name: '中毛皮', count: 1, unit_price: buy(4232), from: 'AH' },
        { item_id: 4289, name: '盐', count: 1, unit_price: saltNpc, from: '商人' },
      ],
    },
    {
      id: 'tanning-cured-light',
      name: '熟化轻毛皮',
      tag: '低本金周转',
      note: '小号冲制皮常用，单价低但周转稳定',
      productId: 4231,
      productName: '熟化轻毛皮',
      made: 1,
      speedKey: 'same_day',
      estBatchPerDay: 40,
      materials: [
        { item_id: 783, name: '轻毛皮', count: 1, unit_price: buy(783), from: 'AH' },
        { item_id: 4289, name: '盐', count: 1, unit_price: saltNpc, from: '商人' },
      ],
    },
  ];

  const rows = [];
  for (const r of recipes) {
    const prodPrice = sell(r.productId);
    if (!prodPrice || r.materials.some((m) => m.unit_price === null)) continue;
    const cost = r.materials.reduce((acc, m) => acc + m.unit_price * m.count, 0);
    const grossRevenue = prodPrice * r.made;
    const netRevenue = Math.round(grossRevenue * NET_FACTOR);
    const profit = netRevenue - cost;
    const roi = cost > 0 ? profit / cost : 0;
    const prodInfo = info(r.productId);

    rows.push({
      id: r.id,
      channel: 'tanning',
      name: r.name,
      subtitle: `${r.tag} · 在售 ${prodInfo.quantity ?? 0} 件`,
      speedKey: r.speedKey,
      cost,
      sellGross: grossRevenue,
      sellUnit: prodPrice,
      made: r.made,
      profit,
      roi,
      estDailyProfit: profit > 0 ? Math.round(profit * Math.min(r.estBatchPerDay, Math.max(5, Math.round((prodInfo.quantity || 200) * 0.08)))) : 0,
      listings: prodInfo.listings ?? 0,
      quantity: prodInfo.quantity ?? 0,
      materials: r.materials,
      note: r.note,
      productId: r.productId,
      productName: r.productName,
      url: `https://wuxianwow.com/ah/trend?item=${r.productId}`,
      actionable: profit > 0,
    });
  }

  return { saltShakerDecision, rows };
}

// 2. 附魔精华 3<->1 无损秒转套利（0专业门槛，右键瞬发）
export function computeEssenceArbitrage(houseData, overrides = {}, options = {}) {
  const sellMode = options.sellMode || 'conservative';
  const buy = (id) => getItemPrice(houseData, overrides, id, 'min_now');
  const sell = (id) => {
    const pMin = getItemPrice(houseData, overrides, id, 'min_now');
    const pQ1 = getItemPrice(houseData, overrides, id, 'q1');
    const pGuide = getItemPrice(houseData, overrides, id, 'guidance');
    if (sellMode === 'guidance') return pGuide ?? pQ1 ?? pMin;
    const vals = [pMin, pQ1, pGuide].filter((v) => v !== null && v > 0);
    return vals.length ? Math.min(...vals) : null;
  };
  const info = (id) => houseData?.tracked_prices?.[id] || {};

  const pairs = [
    { tier: '魔法精华', lesserId: 10938, lesserName: '次级魔法精华', greaterId: 10939, greaterName: '强效魔法精华' },
    { tier: '星界精华', lesserId: 10998, lesserName: '次级星界精华', greaterId: 11082, greaterName: '强效星界精华' },
    { tier: '秘法精华', lesserId: 11134, lesserName: '次级秘法精华', greaterId: 11135, greaterName: '强效秘法精华' },
    { tier: '虚空精华', lesserId: 11174, lesserName: '次级虚空精华', greaterId: 11175, greaterName: '强效虚空精华' },
    { tier: '不灭精华', lesserId: 16202, lesserName: '次级不灭精华', greaterId: 16203, greaterName: '强效不灭精华' },
  ];

  const rows = [];
  for (const p of pairs) {
    const lBuy = buy(p.lesserId);
    const lSell = sell(p.lesserId);
    const gBuy = buy(p.greaterId);
    const gSell = sell(p.greaterId);
    if (!lBuy || !lSell || !gBuy || !gSell) continue;

    // 方向 A: 买 1 强效 -> 右键拆 3 次级卖
    const splitCost = gBuy;
    const splitRev = Math.round(lSell * 3 * NET_FACTOR);
    const splitProfit = splitRev - splitCost;

    // 方向 B: 买 3 次级 -> 右键合 1 强效卖
    const mergeCost = lBuy * 3;
    const mergeRev = Math.round(gSell * NET_FACTOR);
    const mergeProfit = mergeRev - mergeCost;

    const bestIsSplit = splitProfit >= mergeProfit;
    const profit = bestIsSplit ? splitProfit : mergeProfit;
    const cost = bestIsSplit ? splitCost : mergeCost;
    const sellGross = bestIsSplit ? lSell * 3 : gSell;
    const roi = cost > 0 ? profit / cost : 0;
    const targetId = bestIsSplit ? p.lesserId : p.greaterId;
    const targetInfo = info(targetId);
    const sourceId = bestIsSplit ? p.greaterId : p.lesserId;
    const sourceInfo = info(sourceId);

    rows.push({
      id: `essence-${p.lesserId}-${bestIsSplit ? 'split' : 'merge'}`,
      channel: 'essence',
      name: bestIsSplit
        ? `拆解 ${p.greaterName} → 3×${p.lesserName}`
        : `合成 3×${p.lesserName} → ${p.greaterName}`,
      subtitle: `0专业右键瞬发 · 原料在售 ${sourceInfo.quantity ?? 0} · 成品在售 ${targetInfo.quantity ?? 0}`,
      speedKey: 'fast',
      cost,
      sellGross,
      sellUnit: bestIsSplit ? lSell : gSell,
      made: bestIsSplit ? 3 : 1,
      profit,
      roi,
      estDailyProfit: profit > 0 ? Math.round(profit * Math.min(40, Math.max(8, Math.round((targetInfo.quantity || 200) * 0.03)))) : 0,
      listings: targetInfo.listings ?? 0,
      quantity: targetInfo.quantity ?? 0,
      materials: bestIsSplit
        ? [{ item_id: p.greaterId, name: p.greaterName, count: 1, unit_price: gBuy, from: 'AH' }]
        : [{ item_id: p.lesserId, name: p.lesserName, count: 3, unit_price: lBuy, from: 'AH' }],
      note: '无需附魔专业！右键点击即可无损3合1或1拆3，大宗商品按LIFO同价挂出即可快速周转。',
      productId: targetId,
      productName: bestIsSplit ? p.lesserName : p.greaterName,
      url: `https://wuxianwow.com/ah/trend?item=${targetId}`,
      actionable: profit > 0,
      meta: {
        tier: p.tier,
        lesserBuy: lBuy,
        lesserSell: lSell,
        greaterBuy: gBuy,
        greaterSell: gSell,
        splitProfit,
        mergeProfit,
      },
    });
  }
  return rows;
}

// 3. 制皮皮革逐级合成（4轻→中, 5中→重, 6重→厚, 6厚→硬甲）
export function computeLeatherStitching(houseData, overrides = {}, options = {}) {
  const sellMode = options.sellMode || 'conservative';
  const buy = (id) => getItemPrice(houseData, overrides, id, 'min_now');
  const sell = (id) => {
    const pMin = getItemPrice(houseData, overrides, id, 'min_now');
    const pQ1 = getItemPrice(houseData, overrides, id, 'q1');
    const pGuide = getItemPrice(houseData, overrides, id, 'guidance');
    if (sellMode === 'guidance') return pGuide ?? pQ1 ?? pMin;
    const vals = [pMin, pQ1, pGuide].filter((v) => v !== null && v > 0);
    return vals.length ? Math.min(...vals) : null;
  };
  const info = (id) => houseData?.tracked_prices?.[id] || {};

  const steps = [
    { id: 'stitch-med', fromId: 2318, fromName: '轻皮', count: 4, toId: 2319, toName: '中皮' },
    { id: 'stitch-heavy', fromId: 2319, fromName: '中皮', count: 5, toId: 4234, toName: '重皮' },
    { id: 'stitch-thick', fromId: 4234, fromName: '重皮', count: 6, toId: 4304, toName: '厚皮' },
    { id: 'stitch-rugged', fromId: 4304, fromName: '厚皮', count: 6, toId: 8170, toName: '硬甲皮' },
  ];

  const rows = [];
  for (const s of steps) {
    const fromP = buy(s.fromId);
    const toP = sell(s.toId);
    if (!fromP || !toP) continue;
    const cost = fromP * s.count;
    const netRev = Math.round(toP * NET_FACTOR);
    const profit = netRev - cost;
    const roi = cost > 0 ? profit / cost : 0;
    const toInfo = info(s.toId);

    rows.push({
      id: s.id,
      channel: 'stitching',
      name: `${s.count}×${s.fromName} → ${s.toName}`,
      subtitle: `无CD纯合成 · 成品在售 ${(toInfo.quantity ?? 0).toLocaleString()} 张`,
      speedKey: 'fast',
      cost,
      sellGross: toP,
      sellUnit: toP,
      made: 1,
      profit,
      roi,
      estDailyProfit: profit > 0 ? Math.round(profit * 150) : 0,
      listings: toInfo.listings ?? 0,
      quantity: toInfo.quantity ?? 0,
      materials: [{ item_id: s.fromId, name: s.fromName, count: s.count, unit_price: fromP, from: 'AH' }],
      note: '制皮基础合成配方，大宗商品挂单极易成交；当板条箱或冲级需求拉高高阶皮时常出现短时错价。',
      productId: s.toId,
      productName: s.toName,
      url: `https://wuxianwow.com/ah/trend?item=${s.toId}`,
      actionable: profit > 0,
    });
  }
  return rows;
}

// 4. 60级猎人剥皮实地打金 vs 站城套利 G/h 对照
export function computeHunterSkinningRoutes(houseData, overrides = {}) {
  const p = (id) => getItemPrice(houseData, overrides, id, 'q1') ?? getItemPrice(houseData, overrides, id, 'guidance') ?? 0;

  const ruggedLeather = p(8170);
  const ruggedHide = p(8171);
  const thickLeather = p(4304);
  const devilsaur = p(15417);
  const felLeather = p(248825);
  const blackScale = p(15416);
  const pristineHide = p(249428);
  const curedRugged = p(15407);
  const refinedSalt = p(15409);

  // 每小时保守单刷产出估算（60级猎人常规效率，不含极品蓝紫世界掉落）
  const routes = [
    {
      id: 'farm-fel-leather',
      name: '海加尔 / 费伍德高阶恶魔野兽（1.60 团本料）',
      zone: '海加尔山 / 费伍德森林',
      difficulty: '高竞争 · 60级单刷',
      drops: [
        { name: '邪能皮革', id: 248825, qtyPerHour: 42, unit: felLeather },
        { name: '硬甲皮', id: 8170, qtyPerHour: 55, unit: ruggedLeather },
        { name: '无瑕毛皮', id: 249428, qtyPerHour: 10, unit: pristineHide },
      ],
      rawMiscCopper: 45000, // 灰白掉落+金币约 4.5G/h
      tip: '1.60 新团本 42 个制皮配方每件吃 12~24 张邪能皮革，需求最硬、出货最快。',
    },
    {
      id: 'farm-devilsaur',
      name: '安戈洛环形山 · 魔暴龙巡逻线',
      zone: '安戈洛环形山',
      difficulty: '极高竞争 · 猎人追踪野兽占优',
      drops: [
        { name: '魔暴龙皮', id: 15417, qtyPerHour: 14, unit: devilsaur },
        { name: '硬甲皮', id: 8170, qtyPerHour: 40, unit: ruggedLeather },
        { name: '硬甲毛皮', id: 8171, qtyPerHour: 3, unit: ruggedHide },
      ],
      rawMiscCopper: 35000,
      tip: '开启「追踪野兽」+猎豹守护控点；适合非高峰时段（凌晨/上午）单刷。',
    },
    {
      id: 'farm-winterspring',
      name: '冬泉谷 · 霜刃豹 / 奇美拉稳定线',
      zone: '冬泉谷北部/南部',
      difficulty: '低竞争 · 稳定无脑刷',
      drops: [
        { name: '硬甲皮', id: 8170, qtyPerHour: 110, unit: ruggedLeather },
        { name: '厚皮', id: 4304, qtyPerHour: 35, unit: thickLeather },
        { name: '硬甲毛皮', id: 8171, qtyPerHour: 6, unit: ruggedHide },
      ],
      rawMiscCopper: 55000,
      tip: '极稳零压力路线，同时产硬甲毛皮直接供给自己的 71h 筛盐器/鞣革架闭环。',
    },
    {
      id: 'farm-black-dragonscale',
      name: '燃烧平原 / 黑石塔龙人 · 黑龙鳞片线',
      zone: '燃烧平原 / 黑上门口',
      difficulty: '中竞争 · 需拉怪风筝',
      drops: [
        { name: '黑龙鳞片', id: 15416, qtyPerHour: 38, unit: blackScale },
        { name: '硬甲皮', id: 8170, qtyPerHour: 50, unit: ruggedLeather },
      ],
      rawMiscCopper: 40000,
      tip: '直接挂 AH 或配合制皮加工黑龙鳞片护甲/胸甲进一步放大单小时收益。',
    },
  ];

  const tanningBonusPerHide = curedRugged > 0 && refinedSalt > 0
    ? Math.max(0, Math.round(curedRugged * 2 * NET_FACTOR - refinedSalt - ruggedHide))
    : 0;

  return routes
    .map((r) => {
      const ahGross = r.drops.reduce((sum, d) => sum + d.qtyPerHour * d.unit, 0);
      const rawGph = Math.round(ahGross * NET_FACTOR + r.rawMiscCopper);
      const hides = r.drops.find((d) => d.id === 8171)?.qtyPerHour || 0;
      const withTanningGph = rawGph + hides * tanningBonusPerHide;
      return {
        ...r,
        rawGph,
        withTanningGph,
        tanningBonus: hides * tanningBonusPerHide,
      };
    })
    .sort((a, b) => b.rawGph - a.rawGph);
}

// 5. 统一套利大引擎：合并全部渠道并按“极速套利综合分”排名
export function buildArbitrageModel(houseData, overrides = {}, options = {}) {
  if (!houseData) return null;

  const hideUnstable = options.hideUnstable ?? true;
  const hideLowEff = options.hideLowEff ?? true;
  const minProfitCopper = (options.minProfitGold ?? 0) * 10000;
  const maxCapitalCopper = (options.maxCapitalGold ?? 5000) * 10000;

  const { saltShakerDecision, rows: tanningRows } = computeTanningArbitrage(houseData, overrides, options);
  const essenceRows = computeEssenceArbitrage(houseData, overrides, options);
  const stitchRows = computeLeatherStitching(houseData, overrides, options);
  const skinningRoutes = computeHunterSkinningRoutes(houseData, overrides);

  // 60级猎人出门剥皮基准时薪（低于此效率的站桩读条都不值得做！）
  const skinningBenchmarkGph = skinningRoutes[0]?.rawGph || 220000;
  const minAcceptableGph = Math.round(skinningBenchmarkGph * 0.75);

  const nameToId = {};
  for (const it of Object.values(houseData.tracked_prices || {})) {
    if (it?.name && it?.id) nameToId[it.name] = it.id;
  }

  const faction = houseData.key?.includes('horde') ? '部落' : '联盟';
  const enrichOpts = { houseData, overrides, repDiscount: options.repDiscount ?? true, faction };

  const opportunities = [];
  const allVendorOps = [];

  // A. 捡漏直接卖 NPC 商店（买+取邮+卖店，无需读条）
  for (const r of houseData.below_merchant || []) {
    const cost = Math.round(r.cost || 0);
    const profit = Math.round(r.profit || 0);
    const roi = cost > 0 ? profit / cost : 0;
    const activeMinutes = Math.max(2, Math.min(12, Math.ceil((r.units || 1) / 500) + 2));
    const effGph = Math.round((profit / activeMinutes) * 60);
    const isLowEff = effGph < minAcceptableGph || roi < 0.08;
    const op = {
      id: `vendor-${r.item_id}`,
      channel: 'vendor_flip',
      name: `扫货卖NPC：${r.name} ×${r.units}`,
      subtitle: `0税直卖商店 · 约${activeMinutes}分钟 · 折合 ${(effGph / 10000).toFixed(0)}G/h`,
      speedKey: isLowEff ? 'slow' : 'instant',
      activeMinutes,
      effGph,
      lowEfficiency: isLowEff,
      lowEffReason: isLowEff ? `ROI ${(roi * 100).toFixed(1)}% 或时薪 ${(effGph / 10000).toFixed(1)}G/h 低于剥皮基准` : '',
      cost,
      sellGross: Math.round(r.merchant_pays || cost + profit),
      sellUnit: r.units ? Math.round((r.merchant_pays || 0) / r.units) : 0,
      made: r.units || 1,
      profit,
      roi,
      estDailyProfit: profit,
      soldPerDay: null,
      unstable: false,
      materials: [{
        item_id: r.item_id,
        name: r.name,
        count: r.units || 1,
        unit_price: r.units ? Math.round(cost / r.units) : cost,
        from: 'AH',
        buy_where: '拍卖行扫低价单（上号先核对最低单是否还在，买后直卖商店）',
      }],
      note: '单价低于 NPC 商人收购价，拍下后从邮箱取出直接卖给商店即可无风险落袋。注意进游戏先核实当前最低单是否还在！',
      productId: r.item_id,
      productName: r.name,
      url: r.url || `https://wuxianwow.com/ah/trend?item=${r.item_id}`,
    };
    allVendorOps.push(op);
    opportunities.push(op);
  }

  // B. 制皮做了直接卖 NPC 商店（必须按真实读条耗时计算有效时薪！绝不把 1G/h 的苦力排前面）
  for (const r of houseData.crafting_merchant || []) {
    const cost = Math.round(r.materials_cost || 0);
    const profit = Math.round(r.margin || 0);
    const roi = r.roi ?? (cost > 0 ? profit / cost : 0);
    const craftMins = Math.max(1, Number(r.craft_minutes) || 10);
    const activeMinutes = Math.round(craftMins + 3);
    const effGph = Math.round((profit / activeMinutes) * 60);
    const isLowEff = effGph < minAcceptableGph || roi < 0.08;
    const speedKey = !isLowEff && activeMinutes <= 20
      ? 'instant'
      : (!isLowEff ? 'fast' : 'slow');
    const parsedMats = normalizeMaterials(r.materials, nameToId);
    const op = {
      id: `lw-vendor-${r.recipe_id}`,
      channel: 'lw_vendor',
      name: `制皮卖NPC：${r.recipe} ×${r.crafts}`,
      subtitle: `需读条 ${craftMins.toFixed(0)} 分钟 · 仅 ${(effGph / 10000).toFixed(1)}G/h${isLowEff ? ' · 低于剥皮时薪(不推荐)' : ''}`,
      speedKey,
      activeMinutes,
      effGph,
      lowEfficiency: isLowEff,
      lowEffReason: isLowEff
        ? `读条耗时 ${craftMins.toFixed(0)} 分钟，实际仅 ${(effGph / 10000).toFixed(1)}G/h（远低于你出门剥皮 ${(skinningBenchmarkGph / 10000).toFixed(1)}G/h）`
        : '',
      cost,
      sellGross: Math.round(r.sells_for || 0),
      sellUnit: Math.round(r.merchant_pays_each || 0),
      made: r.crafts || 1,
      profit,
      roi,
      estDailyProfit: profit,
      soldPerDay: null,
      unstable: false,
      materials: parsedMats.map((m) => ({
        ...m,
        count: (m.count || 1) * (r.crafts || 1),
        perCraftCount: m.count || 1,
      })),
      note: isLowEff
        ? `⚠️ 效率预警：虽然成品直接卖 NPC 零风险，但制作 ${r.crafts} 件需要读条约 ${craftMins.toFixed(0)} 分钟，折合仅 ${(effGph / 10000).toFixed(1)}G/h，远不如直接出门剥皮（${(skinningBenchmarkGph / 10000).toFixed(1)}G/h）或做高利润拍卖行套利。`
        : `制皮成品直接卖给 NPC 商人（单件卖店 ${r.merchant_pays_each} 铜），耗时短且时薪高于剥皮基准。`,
      productId: r.product_id,
      productName: r.product || r.recipe,
      url: r.recipe_url || `https://wuxianwow.com/recipe/${r.recipe_id}`,
    };
    op.materials = op.materials.map((m) => enrichMaterial(m, enrichOpts));
    allVendorOps.push(op);
    opportunities.push(op);
  }

  // C. 鞣革/熟化（每批操作约 3 分钟）
  for (const r of tanningRows) {
    r.materials = (r.materials || []).map((m) => enrichMaterial(m, enrichOpts));
    const enrichedCost = r.materials.reduce((s, m) => s + (m.unit_price || 0) * (m.count || 1), 0);
    if (enrichedCost > 0) {
      r.cost = Math.round(enrichedCost);
      r.profit = Math.round(r.sellGross * NET_FACTOR) - r.cost;
      r.roi = r.cost > 0 ? r.profit / r.cost : 0;
      r.actionable = r.profit > 0;
    }
    const activeMinutes = 3;
    const batchProfit = Math.max(r.profit, Math.min(r.estDailyProfit || 0, r.profit * 10));
    const effGph = Math.round((Math.max(0, batchProfit) / activeMinutes) * 60);
    const isLowEff = r.roi < 0.06 || effGph < minAcceptableGph;
    r.activeMinutes = activeMinutes;
    r.effGph = effGph;
    r.lowEfficiency = isLowEff;
    if (r.profit > 0) {
      opportunities.push({
        ...r,
        speedKey: isLowEff ? 'slow' : r.speedKey,
        soldPerDay: null,
        unstable: false,
      });
    }
  }

  // D. 附魔精华 3<->1（右键瞬发，单轮约 2 分钟）
  for (const r of essenceRows) {
    r.materials = (r.materials || []).map((m) => enrichMaterial(m, enrichOpts));
    const activeMinutes = 2;
    const batchProfit = Math.max(r.profit, Math.min(r.estDailyProfit || 0, r.profit * 15));
    const effGph = Math.round((Math.max(0, batchProfit) / activeMinutes) * 60);
    const isLowEff = r.roi < 0.06 || effGph < minAcceptableGph;
    r.activeMinutes = activeMinutes;
    r.effGph = effGph;
    r.lowEfficiency = isLowEff;
    if (r.profit > 0) {
      opportunities.push({
        ...r,
        speedKey: isLowEff ? 'slow' : r.speedKey,
        soldPerDay: null,
        unstable: false,
      });
    }
  }

  // E. 皮革合成（单轮约 3 分钟）
  for (const r of stitchRows) {
    r.materials = (r.materials || []).map((m) => enrichMaterial(m, enrichOpts));
    const activeMinutes = 3;
    const batchProfit = Math.max(r.profit, Math.min(r.estDailyProfit || 0, r.profit * 30));
    const effGph = Math.round((Math.max(0, batchProfit) / activeMinutes) * 60);
    const isLowEff = r.roi < 0.06 || effGph < minAcceptableGph;
    r.activeMinutes = activeMinutes;
    r.effGph = effGph;
    r.lowEfficiency = isLowEff;
    if (r.profit > 0) {
      opportunities.push({
        ...r,
        speedKey: isLowEff ? 'slow' : r.speedKey,
        soldPerDay: null,
        unstable: false,
      });
    }
  }

  // F. 制皮成品加工套利（人手买料+制作+挂单仅占 2~3 分钟，其余为挂拍等待）
  const lwCrafts = [];
  for (const r of houseData.crafting_lw || []) {
    const parsedMats = normalizeMaterials(r.materials, nameToId);
    const mats = parsedMats.map((m) => enrichMaterial(m, enrichOpts));
    const computedCost = mats.reduce((sum, m) => sum + (m.unit_price || 0) * (m.count || 1), 0);
    const matCost = computedCost > 0 ? Math.round(computedCost) : Math.round(r.materials_cost || 0);
    const prodOv = overrides[r.product_id];
    const sellGross = prodOv !== undefined && prodOv !== null ? Number(prodOv) * (r.made || 1) : Math.round(r.sells_for || 0);
    const margin = Math.round(sellGross * NET_FACTOR - matCost);
    const roi = matCost > 0 ? margin / matCost : 0;
    const sold = r.sold_per_day ?? null;
    const isCooldown = Boolean(r.cooldown_hours);
    const isUnstable = Boolean(r.unstable);

    const dailyBatchCap = sold !== null && sold >= 100
      ? Math.min(60, (sold * 0.12) / (r.made || 1))
      : Math.min(10, ((sold || 0) * 0.25) / (r.made || 1));

    const estDaily = isCooldown
      ? Math.round((margin / r.cooldown_hours) * 24)
      : (sold !== null ? Math.round(margin * dailyBatchCap) : (r.per_day ?? margin));

    const activeMinutes = isCooldown ? 1 : (sold !== null && sold >= 100 ? 6 : 3);
    const effGph = Math.round((Math.max(0, Math.min(Math.max(margin, estDaily), margin * (sold >= 100 ? 30 : 5))) / activeMinutes) * 60);
    const isLowEff = roi < 0.08 || (estDaily < 5000 && margin < 5000); // 过滤 ROI<8% 或日赚不足50银的碎单
    const baseSpeedKey = isCooldown
      ? 'fast'
      : (sold !== null && sold >= 10 ? 'fast' : (sold !== null && sold >= 2 ? 'same_day' : 'swing'));

    const item = {
      id: `lw-craft-${r.recipe_id || r.product_id}`,
      channel: 'lw_craft',
      name: r.recipe || r.product,
      subtitle: [
        isCooldown ? `${r.cooldown_hours}h冷却(1分钟点完)` : (sold !== null ? `日销约 ${sold.toFixed(1)} 件` : '成交估算中'),
        r.priced_at ? `按${r.priced_at}估价` : '',
        isUnstable ? '价格异动' : '',
      ].filter(Boolean).join(' · '),
      speedKey: isLowEff ? 'slow' : baseSpeedKey,
      activeMinutes,
      effGph,
      lowEfficiency: isLowEff,
      lowEffReason: isLowEff ? 'ROI 低于 8% 或单笔/日赚金额过小' : '',
      cost: matCost,
      sellGross,
      sellUnit: Math.round(sellGross / (r.made || 1)),
      made: r.made || 1,
      profit: margin,
      roi,
      estDailyProfit: Math.max(0, estDaily),
      soldPerDay: sold,
      unstable: isUnstable,
      cooldownHours: r.cooldown_hours || 0,
      materials: mats,
      note: isUnstable
        ? '注意：该成品近期价格大幅波动或高于历史参考价，入场前务必在游戏内核实当前最低一口价与实际卖墙厚度！'
        : '按当前市场最低合理卖价扣除 5% 手续费计算；优先选择日销量 ≥ 2 且材料易购齐的配方。',
      productId: r.product_id,
      productName: r.product || r.recipe,
      url: r.url || r.recipe_url || `https://wuxianwow.com/ah/trend?item=${r.product_id}`,
      recipeUrl: r.recipe_url || null,
    };

    lwCrafts.push(item);
    if (margin > 0) opportunities.push(item);
  }

  // G. 低价捡漏转手（flip）
  const flips = [];
  for (const r of houseData.flips || []) {
    const cost = Math.round(r.cost || 0);
    const profit = Math.round(r.profit || 0);
    const roi = cost > 0 ? profit / cost : 0;
    const sold = r.sold ?? null;
    const activeMinutes = 2;
    const effGph = Math.round((profit / activeMinutes) * 60);
    const isLowEff = roi < 0.15 || profit < 10000; // 捡漏至少 1G 以上且 ROI >= 15%
    const baseSpeedKey = sold !== null && sold >= 5 ? 'fast' : (sold !== null && sold >= 1 ? 'same_day' : 'swing');

    const item = {
      id: `flip-${r.item_id}`,
      channel: 'ah_flip',
      name: `捡漏转手：${r.name}${r.units > 1 ? ` ×${r.units}` : ''}`,
      subtitle: `${sold !== null ? `日销约 ${sold.toFixed(1)} 件` : '成交未知'} · 建议重挂 ${(Math.round(r.relist_price || 0) / 10000).toFixed(2)}G`,
      speedKey: isLowEff ? 'slow' : baseSpeedKey,
      activeMinutes,
      effGph,
      lowEfficiency: isLowEff,
      lowEffReason: isLowEff ? '捡漏利润不足 1G 或安全边际不够' : '',
      cost,
      sellGross: Math.round((r.relist_price || 0) * (r.units || 1)),
      sellUnit: Math.round(r.relist_price || 0),
      made: r.units || 1,
      profit,
      roi,
      estDailyProfit: profit,
      soldPerDay: sold,
      unstable: false,
      materials: [{
        item_id: r.item_id,
        name: r.name,
        count: r.units || 1,
        unit_price: Math.round(cost / (r.units || 1)),
        from: 'AH',
        buy_where: '拍卖行扫低价单（上号先核对当前最低一口价与卖墙）',
      }],
      note: `快照时该物品挂单显著低于指导价（${Math.round(r.guidance || 0)} 铜）。此类机会失效最快，上号后请先核对低价单是否已被扫走。`,
      productId: r.item_id,
      productName: r.name,
      url: r.url || `https://wuxianwow.com/ah/trend?item=${r.item_id}`,
    };
    flips.push(item);
    if (profit > 0) opportunities.push(item);
  }

  // 综合“极速套利评分”：必须同时满足 高有效时薪(vs剥皮) × 快周转 × 健康ROI
  const speedMultiplier = { instant: 2.6, fast: 2.0, same_day: 1.3, swing: 0.7, slow: 0.12 };
  for (const op of opportunities) {
    const baseGold = Math.max(op.estDailyProfit || 0, op.profit || 0) / 10000;
    const mult = speedMultiplier[op.speedKey] ?? 1.0;
    // ROI 门槛惩罚：<5% 狠罚，<10% 打折，>20% 正常加权
    const roiFactor = op.roi < 0.05
      ? 0.2
      : op.roi < 0.1
        ? 0.55
        : Math.min(1.6, 0.8 + op.roi * 0.6);
    // 有效操作时薪相对猎人剥皮时薪的倍率
    const gphRatio = Math.min(2.5, Math.max(0.15, (op.effGph || 0) / Math.max(10000, skinningBenchmarkGph)));
    const stabilityPenalty = op.unstable ? 0.3 : 1.0;
    op.speedScore = Number((Math.log1p(Math.max(0, baseGold)) * 22 * mult * roiFactor * Math.sqrt(gphRatio) * stabilityPenalty).toFixed(1));
  }

  // 过滤 + 排序
  const filteredOpportunities = opportunities
    .filter((op) => {
      if (hideUnstable && op.unstable) return false;
      if (hideLowEff && op.lowEfficiency) return false;
      if (op.profit < minProfitCopper) return false;
      if (op.cost > maxCapitalCopper) return false;
      return true;
    })
    .sort((a, b) => b.speedScore - a.speedScore);

  // Top 3 决策摘要卡数据（只从高效套利中选榜首！）
  const fastestInstant =
    filteredOpportunities.find((o) => o.speedKey === 'instant') ||
    filteredOpportunities.find((o) => o.speedKey === 'fast') ||
    filteredOpportunities[0] ||
    null;

  const bestLwCraft =
    lwCrafts
      .filter((c) => c.profit > 0 && (!hideUnstable || !c.unstable) && (!hideLowEff || !c.lowEfficiency) && c.cost <= maxCapitalCopper)
      .sort((a, b) => (b.estDailyProfit || 0) - (a.estDailyProfit || 0))[0] || null;

  const bestSkinning = skinningRoutes[0] || null;

  return {
    saltShakerDecision,
    tanningRows,
    essenceRows,
    stitchRows,
    lwCrafts,
    flips,
    allVendorOps,
    skinningRoutes,
    skinningBenchmarkGph,
    opportunities: filteredOpportunities,
    allOpportunitiesCount: opportunities.length,
    hero: {
      fastestInstant,
      bestLwCraft,
      bestSkinning,
    },
  };
}
