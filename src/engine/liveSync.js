const MCP_URL = 'https://wuxianwow.com/mcp';
const PRICES_BASE = 'https://wuxianwow.com/ah/data/prices';

const TRACKED_ITEM_IDS = new Set([
  8150, 15409, 4289,
  2318, 2319, 4234, 4304, 8170, 12810, 15417, 248825,
  783, 4231, 4232, 4233, 4235, 4236, 8169, 8172, 8171, 15407, 249428,
  15416, 15414, 15415, 15412, 15408, 15419, 8165, 4461, 8167,
  10938, 10939, 10998, 11082, 11134, 11135, 11174, 11175, 16202, 16203,
  14344, 13468, 12363, 14227, 14341, 7080, 7082, 7076, 7078, 12808, 12803,
]);

async function callMcp(name, args) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  if (!res.ok) throw new Error(`MCP 请求失败 (${res.status})`);
  const payload = await res.json();
  const txt = payload?.result?.content?.[0]?.text;
  if (!txt) throw new Error('MCP 返回内容为空');
  return JSON.parse(txt);
}

/**
 * 免开游戏实时拉取指定国服拍卖行数据（直连无限图鉴公开 CORS 接口）
 */
export async function fetchLiveHouseSnapshot(houseKey, houseLabel) {
  const [dealsLW, writsLW, priceRes] = await Promise.all([
    callMcp('auction_house', {
      view: 'deals',
      house: houseKey,
      profession: '制皮',
      limit: 60,
    }),
    callMcp('auction_house', {
      view: 'writs',
      house: houseKey,
      profession: '制皮',
      limit: 20,
    }),
    fetch(`${PRICES_BASE}/${houseKey}.json`),
  ]);

  if (!priceRes.ok) throw new Error(`全量价格表拉取失败 (${priceRes.status})`);
  const fullPrices = await priceRes.json();

  const trackedPrices = {};
  for (const item of fullPrices.items || []) {
    if (TRACKED_ITEM_IDS.has(item.item_id) && !item.bonus) {
      trackedPrices[item.item_id] = {
        id: item.item_id,
        name: item.name,
        guidance: item.guidance ?? null,
        q1: item.q1 ?? null,
        q3: item.q3 ?? null,
        min: item.min ?? null,
        min_now: item.min_now ?? item.min ?? null,
        listings: item.listings ?? 0,
        quantity: item.quantity ?? 0,
        change_1d: item.change_1d ?? null,
      };
    }
  }

  return {
    key: houseKey,
    label: houseLabel,
    day: dealsLW.snapshot_day || fullPrices.day,
    collected_at: dealsLW.snapshot?.collected_at || fullPrices.collected_at || '',
    age_text: dealsLW.house?.age_text || '',
    reliable: Boolean(dealsLW.reliable),
    listings: dealsLW.snapshot?.listings ?? 0,
    items_on_sale: dealsLW.snapshot?.items_on_sale ?? fullPrices.total ?? 0,
    insights: dealsLW.insights || [],
    below_merchant: (dealsLW.advice?.below_merchant?.rows || []).slice(0, 20),
    crafting_merchant: (dealsLW.advice?.crafting_merchant?.rows || []).slice(0, 20),
    crafting_lw: (dealsLW.advice?.crafting?.rows || []).slice(0, 60),
    flips: (dealsLW.advice?.flip?.rows || []).slice(0, 30),
    still_falling: (dealsLW.advice?.still_falling?.rows || []).slice(0, 15),
    price_spike: (dealsLW.advice?.price_spike?.rows || []).slice(0, 15),
    writs_lw: (writsLW.rows || []).slice(0, 20),
    tracked_prices: trackedPrices,
    liveSyncedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
  };
}
