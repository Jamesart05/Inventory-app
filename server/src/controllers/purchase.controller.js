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

async function listPurchases(req, res) {
  const { page = 1, pageSize = 20 } = req.query;
  const take = Math.min(Number(pageSize) || 20, 100);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;
  const where = { ownerId: req.user.id };

  const [purchases, total] = await Promise.all([
    prisma.purchase.findMany({
      where,
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    }),
    prisma.purchase.count({ where }),
  ]);

  res.json({ purchases, total, page: Number(page), pageSize: take });
}

async function getPurchase(req, res) {
  const purchase = await prisma.purchase.findFirst({
    where: { id: req.params.id, ownerId: req.user.id },
    include: { items: true },
  });
  if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
  res.json({ purchase });
}

// Record a stock-in purchase/restock. Mirrors createSale: idempotent by
// clientId so an offline-queued purchase can be retried safely. Unlike
// sales, purchases never conflict with stock (you can always receive more),
// but an edited unit price updates the item's costPrice going forward.
async function createPurchase(req, res) {
  const { clientId, supplierName, note, items, discountType, discountValue } = req.body;
  const ownerId = req.user.id;

  if (!clientId) return res.status(400).json({ error: 'clientId is required' });
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'At least one item is required' });
  }

  const existing = await prisma.purchase.findUnique({ where: { clientId }, include: { items: true } });
  if (existing) {
    if (existing.ownerId !== ownerId) return res.status(409).json({ error: 'clientId already in use' });
    return res.status(200).json({ purchase: existing, idempotent: true });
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

  const lineData = items.map((line) => {
    const dbItem = dbItemMap.get(line.itemId);
    const qty = Number(line.quantity);
    const unitPrice = round2(Number(line.unitPrice));
    return {
      itemId: dbItem.id,
      name: dbItem.name,
      unit: dbItem.unit,
      quantity: qty,
      unitPrice,
      lineTotal: round2(qty * unitPrice),
    };
  });

  try {
    const purchase = await prisma.$transaction(async (tx) => {
      const created = await tx.purchase.create({
        data: {
          clientId,
          ownerId,
          supplierName: supplierName || null,
          note: note || null,
          subtotal,
          discountType: discountType || 'AMOUNT',
          discountValue: discountValue || 0,
          total,
          items: { create: lineData },
        },
        include: { items: true },
      });

      const qtyByItem = lineData.reduce((acc, l) => {
        acc[l.itemId] = (acc[l.itemId] || 0) + l.quantity;
        return acc;
      }, {});
      for (const [itemId, qtyDelta] of Object.entries(qtyByItem)) {
        await tx.item.update({ where: { id: itemId }, data: { quantity: { increment: qtyDelta } } });
      }

      // Last line wins if the same item appears twice with different prices.
      const lastPriceByItem = new Map();
      for (const line of lineData) lastPriceByItem.set(line.itemId, line.unitPrice);
      for (const [itemId, unitPrice] of lastPriceByItem.entries()) {
        const dbItem = dbItemMap.get(itemId);
        if (Number(dbItem.costPrice) !== unitPrice) {
          await tx.item.update({ where: { id: itemId }, data: { costPrice: unitPrice } });
        }
      }

      for (const line of lineData) {
        await tx.movement.create({
          data: {
            itemId: line.itemId,
            userId: ownerId,
            type: 'STOCK_IN',
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            reference: `PURCHASE:${created.id}`,
            note: note || null,
          },
        });
      }

      return created;
    });

    res.status(201).json({ purchase });
  } catch (err) {
    if (err.code === 'P2002' && err.meta?.target?.includes?.('clientId')) {
      const already = await prisma.purchase.findUnique({ where: { clientId }, include: { items: true } });
      if (already) return res.status(200).json({ purchase: already, idempotent: true });
    }
    throw err;
  }
}

module.exports = { listPurchases, getPurchase, createPurchase };
