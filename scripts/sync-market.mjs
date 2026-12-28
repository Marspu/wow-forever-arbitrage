import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'public', 'data', 'snapshot.json');

const MCP_URL = 'https://wuxianwow.com/mcp';
const PRICES_BASE = 'https://wuxianwow.com/ah/data/prices';

export const HOUSES = [
  { key: 'pvp-horde', label: 'PvP · 部落' },
  { key: 'pvp-alliance', label: 'PvP · 联盟' },
  { key: 'normal-horde', label: '普通 · 部落' },
  { key: 'normal-alliance', label: '普通 · 联盟' },
];

// 核心跟踪物品 ID（剥皮、制皮、筛盐/鞣革、附魔精华互转、热门耗材）
export const TRACKED_ITEM_IDS = new Set([
  // 盐 & 熟化核心
  8150,   // 石中盐
  15409,  // 精炼石中盐
  4289,   // 盐 (NPC 售 50 铜)
  // 皮革
  2318,   // 轻皮
  2319,   // 中皮
  4234,   // 重皮
  4304,   // 厚皮
  8170,   // 硬甲皮
  12810,  // 魔化皮
  15417,  // 魔暴龙皮
  248825, // 邪能皮革
  // 毛皮与熟化毛皮
  783,    // 轻毛皮
  4231,   // 熟化轻毛皮
  4232,   // 中毛皮
  4233,   // 熟化中毛皮
  4235,   // 重毛皮
  4236,   // 熟化重毛皮
  8169,   // 厚毛皮
  8172,   // 熟化厚毛皮
  8171,   // 硬甲毛皮
  15407,  // 熟化毛皮
  249428, // 无瑕毛皮
  // 鳞片与特殊剥皮产出
  15416,  // 黑龙鳞片
  15414,  // 红龙鳞片
  15415,  // 蓝龙鳞片
  15412,  // 绿龙鳞片
  15408,  // 铁羽
  15419,  // 战熊皮革
  8165,   // 磨损的龙鳞
  4461,   // 迅猛龙的外皮
  8167,   // 龟壳
  // 附魔精华（0专业门槛 3<->1 秒套利）
  10938,  // 次级魔法精华
  10939,  // 强效魔法精华
  10998,  // 次级星界精华
  11082,  // 强效星界精华
  11134,  // 次级秘法精华
  11135,  // 强效秘法精华
  11174,  // 次级虚空精华
  11175,  // 强效虚空精华
  16202,  // 次级不灭精华
  16203,  // 强效不灭精华
  // 其他常用参考锚点
  14344,  // 大块魔光碎片
  13468,  // 黑莲花
  12363,  // 奥术水晶
  14227,  // 铁网蛛丝
  14341,  // 符文线
  7080,   // 水之精华
  7082,   // 空气精华
  7076,   // 大地精华
  7078,   // 火焰精华
  12808,  // 死灵精华
  12803,  // 生命精华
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
  if (!res.ok) {
    throw new Error(`MCP ${name} failed: HTTP ${res.status}`);
  }
  const payload = await res.json();
  const text = payload?.result?.content?.[0]?.text;
  if (!text) {
    throw new Error(`MCP ${name} returned empty content`);
  }
  return JSON.parse(text);
}

async function fetchHouseData(house) {
  const [dealsLW, writsLW, priceRes] = await Promise.all([
    callMcp('auction_house', {
      view: 'deals',
      house: house.key,
      profession: '制皮',
      limit: 60,
    }),
    callMcp('auction_house', {
      view: 'writs',
      house: house.key,
      profession: '制皮',
      limit: 20,
    }),
    fetch(`${PRICES_BASE}/${house.key}.json`),
  ]);

  if (!priceRes.ok) {
    throw new Error(`Prices JSON ${house.key} failed: HTTP ${priceRes.status}`);
  }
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
    key: house.key,
    label: house.label,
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
  };
}

async function main() {
  console.log('[sync] Fetching live CN WoW Forever market snapshots from wuxianwow.com ...');
  const results = {};

  for (const house of HOUSES) {
    process.stdout.write(`  - ${house.label} (${house.key}) ... `);
    const data = await fetchHouseData(house);
    results[house.key] = data;
    console.log(
      `OK (${data.collected_at}, ${data.listings} listings, ${data.crafting_lw.length} LW crafts, ${data.below_merchant.length} vendor flips)`
    );
  }

  const output = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    source_name: '无限图鉴 wuxianwow.com（国服免开游戏自动同步）',
    source_url: 'https://wuxianwow.com/ah',
    houses: results,
  };

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(output, null, 2), 'utf8');
  const stat = await fs.stat(OUT_FILE);
  console.log(`[sync] Saved ${OUT_FILE} (${(stat.size / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error('[sync] Failed:', err);
  process.exit(1);
});
