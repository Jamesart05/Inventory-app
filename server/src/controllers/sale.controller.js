const prisma = require('../lib/prisma');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function computeTotals(lines, discountType, discountValue) {
  const subtotal = round2(lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0));
  const discounted =
    discountType === 'PERCENT' ? subtotal - (subtotal * (discountValue || 0)) / 100 : subtotal - (discountValue || 0);
  return { subtotal, total: round2(Math.max(0, discounted)) };
}

// List sales for the logged-in user (most recent first).
async function listSales(req, res) {
  const { page = 1, pageSize = 20 } = req.query;
  const take = Math.min(Number(pageSize) || 20, 100);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;
  const where = { ownerId: req.user.id };

  const [sales, total] = await Promise.all([
    prisma.sale.findMany({
      where,
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    }),
    prisma.sale.count({ where }),
  ]);

  res.json({ sales, total, page: Number(page), pageSize: take });
}

async function getSale(req, res) {
  const sale = await prisma.sale.findFirst({
    where: { id: req.params.id, ownerId: req.user.id },
    include: { items: true },
  });
  if (!sale) return res.status(404).json({ error: 'Sale not found' });
  res.json({ sale });
}

// Record a till sale. `clientId` is generated on the device so the same
// sale can be queued offline and retried on sync without being recorded
// twice — if it already exists, we return the existing record instead of
// erroring, so a flaky retry is harmless.
async function createSale(req, res) {
  const { clientId, customerName, note, priceType, items, discountType, discountValue } = req.body;
  const ownerId = req.user.id;

  if (!clientId) return res.status(400).json({ error: 'clientId is required' });
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'At least one item is required' });
  }

  const existing = await prisma.sale.findUnique({ where: { clientId }, include: { items: true } });
  if (existing) {
    if (existing.ownerId !== ownerId) return res.status(409).json({ error: 'clientId already in use' });
    return res.status(200).json({ sale: existing, idempotent: true });
  }

  for (const line of items) {
    const qty = Number(line.quantity);
    const price = Number(line.unitPrice);
    if (!line.itemId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      return res.status(400).json({ error: 'Each line needs itemId, a positive quantity, and a non-negative unitPrice' });
    }
  }

  const itemIds = [...new Set(items.map((i) => i.itemId))];
  const dbItems = await prisma.item.findMany({ where: { id: { in: itemIds }, ownerId } });
  const dbItemMap = new Map(dbItems.map((i) => [i.id, i]));

  for (const line of items) {
    if (!dbItemMap.has(line.itemId)) {
      return res.status(404).json({ error: `Item ${line.itemId} not found` });
    }
  }

  const normalizedLines = items.map((line) => ({ quantity: Number(line.quantity), unitPrice: Number(line.unitPrice) }));
  const { subtotal, total } = computeTotals(normalizedLines, discountType, Number(discountValue) || 0);

  // Track running "committed" decrements per item within this one sale, so
  // that two lines for the same item in one sale still flag conflicts
  // correctly (rather than each line checking the same stale DB quantity).
  const runningQty = new Map(dbItems.map((i) => [i.id, i.quantity]));
  let hasStockConflict = false;

  const lineData = items.map((line) => {
    const dbItem = dbItemMap.get(line.itemId);
    const qty = Number(line.quantity);
    const unitPrice = round2(Number(line.unitPrice));
    const before = runningQty.get(line.itemId);
    const after = before - qty;
    runningQty.set(line.itemId, after);
    const shortBy = after < 0 ? Math.abs(after) : 0;
    if (shortBy > 0) hasStockConflict = true;
    return {
      itemId: dbItem.id,
      name: dbItem.name,
      unit: dbItem.unit,
      quantity: qty,
      unitPrice,
      lineTotal: round2(qty * unitPrice),
      shortBy,
    };
  });

  try {
    const sale = await prisma.$transaction(async (tx) => {
      const created = await tx.sale.create({
        data: {
          clientId,
          ownerId,
          customerName: customerName || null,
          note: note || null,
          priceType: priceType || 'RETAIL',
          subtotal,
          discountType: discountType || 'AMOUNT',
          discountValue: discountValue || 0,
          total,
          hasStockConflict,
          items: { create: lineData },
        },
        include: { items: true },
      });

      for (const [itemId, qtyDelta] of Object.entries(
        lineData.reduce((acc, l) => {
          acc[l.itemId] = (acc[l.itemId] || 0) + l.quantity;
          return acc;
        }, {})
      )) {
        await tx.item.update({ where: { id: itemId }, data: { quantity: { decrement: qtyDelta } } });
      }

      for (const line of lineData) {
        await tx.movement.create({
          data: {
            itemId: line.itemId,
            userId: ownerId,
            type: 'STOCK_OUT',
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            reference: `SALE:${created.id}`,
            note: note || null,
          },
        });
      }

      return created;
    });

    res.status(201).json({ sale });
  } catch (err) {
    if (err.code === 'P2002' && err.meta?.target?.includes?.('clientId')) {
      const already = await prisma.sale.findUnique({ where: { clientId }, include: { items: true } });
      if (already) return res.status(200).json({ sale: already, idempotent: true });
    }
    throw err;
  }
}

module.exports = { listSales, getSale, createSale };
