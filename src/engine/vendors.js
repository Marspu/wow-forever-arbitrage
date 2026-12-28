import vendorCatalog from '../data/vendorCatalog.json' with { type: 'json' };

const byName = {};
for (const entry of Object.values(vendorCatalog)) {
  if (entry?.name) byName[entry.name] = entry;
}

// 60级猎人常见剥皮自产材料产地参考（NPC不售，可AH买也可猎人自剥）
const SKINNING_TIPS = {
  '硬甲皮': '冬泉谷霜刃豹/奇美拉、安戈洛野兽',
  '硬甲毛皮': '冬泉谷/安戈洛55+野兽伴生剥皮',
  '厚皮': '冬泉谷/菲拉斯/辛特兰45-55级野兽',
  '厚毛皮': '菲拉斯/辛特兰/冬泉谷伴生剥皮',
  '重皮': '荆棘谷/凄凉之地/阿拉希30-45级野兽',
  '重毛皮': '荆棘谷/凄凉之地伴生剥皮',
  '中皮': '赤脊山/湿地/暮色森林20-30级野兽',
  '轻皮': '艾尔文森林/西部荒野/丹莫罗',
  '魔暴龙皮': '安戈洛环形山魔暴龙（猎人追踪野兽）',
  '邪能皮革': '海加尔山/费伍德60级恶魔野兽',
  '无瑕毛皮': '1.60高阶野兽剥皮产出',
  '无瑕鳞片': '1.60高阶龙类/鳞甲野兽剥皮产出',
  '黑龙鳞片': '燃烧平原/黑石塔龙人',
  '红龙鳞片': '湿地/燃烧平原红龙',
  '蓝龙鳞片': '艾萨拉/冬泉谷蓝龙',
  '绿龙鳞片': '沉没的神庙/悲伤沼泽绿龙',
  '战熊皮': '冬泉谷/费伍德熊类剥皮',
  '战熊皮革': '冬泉谷/费伍德熊类剥皮',
  '霜刃豹皮革': '冬泉谷北部霜刃豹',
  '奇美拉皮革': '冬泉谷南部奇美拉',
  '厚蝎鳞': '希利苏斯/燃烧平原蝎子',
  '迅猛龙的外皮': '荆棘谷/尘泥沼泽迅猛龙',
  '暗影猎豹毛皮': '悲伤沼泽/荆棘谷暗影猎豹',
  '龟壳': '辛特兰/尘泥沼泽/塔纳利斯海龟',
};

// 可自制或非剥皮的中间材料提示（避免误标成“猎人自剥”）
const SELF_MAKE_TIPS = {
  '魔化皮': '附魔转化：1×硬甲皮 + 1×次级不灭精华',
  '厚重护甲片': '制皮自制：5×厚皮',
  '熟化毛皮': '营火+鞣革架：1×精炼石中盐 + 1×硬甲毛皮 → 2×熟化毛皮',
  '熟化厚毛皮': '制皮自制：1×厚毛皮 + 1×石中盐',
  '熟化重毛皮': '制皮自制：1×重毛皮 + 3×盐',
  '精炼石中盐': '制皮 71h 筛盐器：1×石中盐',
};

function formatCopperBrief(copper) {
  const n = Math.round(Math.abs(copper || 0));
  const g = Math.floor(n / 10000);
  const s = Math.floor((n % 10000) / 100);
  const c = n % 100;
  const parts = [];
  if (g) parts.push(`${g}金`);
  if (s) parts.push(`${s}银`);
  if (c || !parts.length) parts.push(`${c}铜`);
  return parts.join('');
}

export function getAllVendorItems() {
  return Object.values(vendorCatalog).sort((a, b) => a.base_price - b.base_price);
}

export function lookupVendorItem(itemId, name) {
  if (itemId != null && vendorCatalog[String(itemId)]) {
    return vendorCatalog[String(itemId)];
  }
  if (name && byName[name]) {
    return byName[name];
  }
  return null;
}

export function formatVendorSpot(vendorInfo, faction = '联盟') {
  if (!vendorInfo) return '';
  const spot = faction === '部落'
    ? (vendorInfo.horde || vendorInfo.alliance)
    : (vendorInfo.alliance || vendorInfo.horde);
  if (!spot) return '主城制皮/商业供应商';
  const loc = [spot.zone, spot.place].filter(Boolean).join('·');
  const coords = spot.x != null && spot.y != null ? ` (${spot.x}, ${spot.y})` : '';
  return `${loc}${coords} · ${spot.npc}（${spot.title}）`;
}

/**
 * 为任意配方材料补全：NPC固定价（原价/尊敬9折）、与AH现价智能比价、明确“去哪买”与具体NPC坐标
 */
export function enrichMaterial(mat, { houseData, overrides = {}, repDiscount = true, faction = '联盟' }) {
  const vInfo = lookupVendorItem(mat.item_id, mat.name);
  const itemId = mat.item_id ?? vInfo?.id ?? null;

  // 1. 拍卖行参考单价（优先用户覆盖 -> tracked_prices min_now -> 配方自带单价）
  const hasOverride = itemId != null && overrides[itemId] !== undefined && overrides[itemId] !== null;
  const tracked = itemId != null ? houseData?.tracked_prices?.[itemId] : null;
  const ahPrice = hasOverride
    ? Number(overrides[itemId])
    : (mat.from === '商人' ? (tracked?.min_now ?? tracked?.guidance ?? null) : (tracked?.min_now ?? mat.unit_price ?? null));

  // 2. NPC 固定价（写入客户端常驻商人价，支持尊敬 9 折）
  const npcBasePrice = vInfo ? vInfo.base_price : (mat.from === '商人' ? mat.unit_price : null);
  const npcEffectivePrice = vInfo
    ? (repDiscount ? vInfo.honored_price : vInfo.base_price)
    : (mat.from === '商人' ? Math.round((mat.unit_price || 0) * (repDiscount ? 0.9 : 1)) : null);

  // 3. 智能比价：选最省钱渠道（若用户显式手动覆盖了价格，则以用户覆盖价为准）
  let buyChannel = 'AH';
  let unitPrice = ahPrice ?? mat.unit_price ?? 0;
  let buyWhere = '拍卖行收购';
  let priceCompareNote = '';

  if (npcEffectivePrice !== null && !hasOverride) {
    const npcSpotText = formatVendorSpot(vInfo, faction);
    if (ahPrice === null || ahPrice <= 0 || npcEffectivePrice <= ahPrice) {
      buyChannel = '商人';
      unitPrice = npcEffectivePrice;
      buyWhere = npcSpotText;
      if (ahPrice !== null && ahPrice > npcEffectivePrice) {
        priceCompareNote = `比AH省 ${formatCopperBrief(ahPrice - npcEffectivePrice)}/个`;
      } else {
        priceCompareNote = repDiscount ? 'NPC常驻固定价(尊敬9折)' : 'NPC常驻固定价';
      }
    } else {
      buyChannel = 'AH';
      unitPrice = ahPrice;
      buyWhere = `拍卖行更便宜（NPC ${repDiscount ? '9折' : '原价'}为 ${formatCopperBrief(npcEffectivePrice)}，售于 ${npcSpotText}）`;
      priceCompareNote = `AH比NPC省 ${formatCopperBrief(npcEffectivePrice - ahPrice)}/个`;
    }
  } else {
    const skinTip = SKINNING_TIPS[mat.name];
    const makeTip = SELF_MAKE_TIPS[mat.name];
    if (skinTip) {
      buyWhere = `拍卖行收购（或猎人自剥：${skinTip}）`;
    } else if (makeTip) {
      buyWhere = `拍卖行收购（或${makeTip}）`;
    }
  }

  return {
    ...mat,
    item_id: itemId,
    from: buyChannel,
    unit_price: Math.round(unitPrice),
    ah_price: ahPrice,
    npc_base_price: npcBasePrice,
    npc_effective_price: npcEffectivePrice,
    buy_where: buyWhere,
    compare_note: priceCompareNote,
    vendor_info: vInfo || null,
  };
}
