/**
 * 生成可直接粘贴进游戏内 Auctionator 插件的采购清单导入字符串
 * Auctionator 导入格式: 清单名^"物品名1"^"物品名2"...
 */
export function buildAuctionatorImportString(listName, materials) {
  const uniqueAhNames = [];
  const seen = new Set();
  for (const m of materials || []) {
    if (m.from === '商人') continue;
    const name = String(m.name || '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    uniqueAhNames.push(`"${name}"`);
  }
  if (uniqueAhNames.length === 0) return '';
  return `${listName}^${uniqueAhNames.join('^')}`;
}

export function buildReadableChecklist(opportunity, formatCopperText) {
  const lines = [
    `【${opportunity.name}】`,
    `成本: ${formatCopperText(opportunity.cost)} | 预期税后净利: ${formatCopperText(opportunity.profit)}`,
    '--- 采购清单 ---',
  ];
  for (const m of opportunity.materials || []) {
    const src = m.from === '商人' ? 'NPC商人购买' : '拍卖行购买';
    lines.push(`- ${m.name} ×${m.count} (${src}, 参考单价 ${formatCopperText(m.unit_price)})`);
  }
  return lines.join('\n');
}
