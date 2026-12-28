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
    `总成本: ${formatCopperText(opportunity.cost)} | 预期税后净利: ${formatCopperText(opportunity.profit)}`,
    '--- 材料与采购路线 ---',
  ];
  for (const m of opportunity.materials || []) {
    const src = m.from === '商人' ? '🏪NPC' : '🏛️AH';
    const where = m.buy_where ? ` | 地点: ${m.buy_where}` : '';
    const sub = formatCopperText((m.unit_price || 0) * (m.count || 1));
    lines.push(`- ${m.name} ×${m.count} [${src}] 单价 ${formatCopperText(m.unit_price)} (小计 ${sub})${where}`);
  }
  return lines.join('\n');
}
