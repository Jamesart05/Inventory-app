const prisma = require('../lib/prisma');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

// List movements for the logged-in user, optionally filtered by item, type,
// a date range, or category (sale / purchase / adjustment — derived from the
// movement's `reference`, since sale/purchase movements are tagged
// "SALE:<id>" / "PURCHASE:<id>" by the sale/purchase controllers).
async function listMovements(req, res) {
  const { itemId, type, category, from, to, page = 1, pageSize = 20 } = req.query;
  const where = { userId: req.user.id };
  if (itemId) where.itemId = itemId;
  if (type) where.type = type;
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = new Date(from);
    if (to) where.createdAt.lte = new Date(to);
  }
  if (category === 'sale') where.reference = { startsWith: 'SALE:' };
  else if (category === 'purchase') where.reference = { startsWith: 'PURCHASE:' };
  else if (category === 'adjustment') {
    where.AND = [
      { OR: [{ reference: null }, { NOT: { reference: { startsWith: 'SALE:' } } }] },
      { OR: [{ reference: null }, { NOT: { reference: { startsWith: 'PURCHASE:' } } }] },
    ];
  }

  const take = Math.min(Number(pageSize) || 20, 100);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;

  const [movements, total] = await Promise.all([
    prisma.movement.findMany({
      where,
      include: { item: { select: { id: true, name: true, barcode: true, unit: true } } },
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    }),
    prisma.movement.count({ where }),
  ]);

  res.json({ movements, total, page: Number(page), pageSize: take });
}

// Totals for a date range: how much was sold and bought (in money, from the
// Sale/Purchase records themselves so discounts are accounted for), plus a
// count of manual stock adjustments in and out. Used by the Movements page's
// day/week/month/year summary.
async function getMovementsSummary(req, res) {
  const { from, to } = req.query;
  if (!from || !to) {
    return res.status(400).json({ error: 'from and to query params are required (ISO date strings)' });
  }
  const fromDate = new Date(from);
  const toDate = new Date(to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    return res.status(400).json({ error: 'from and to must be valid dates' });
  }

  const ownerId = req.user.id;
  const dateFilter = { gte: fromDate, lte: toDate };

  const [salesAgg, purchasesAgg, adjustments] = await Promise.all([
    prisma.sale.aggregate({
      where: { ownerId, createdAt: dateFilter },
      _sum: { total: true },
      _count: true,
    }),
    prisma.purchase.aggregate({
      where: { ownerId, createdAt: dateFilter },
      _sum: { total: true },
      _count: true,
    }),
    prisma.movement.findMany({
      where: {
        userId: ownerId,
        createdAt: dateFilter,
        AND: [
          { OR: [{ reference: null }, { NOT: { reference: { startsWith: 'SALE:' } } }] },
          { OR: [{ reference: null }, { NOT: { reference: { startsWith: 'PURCHASE:' } } }] },
        ],
      },
      select: { type: true, quantity: true },
    }),
  ]);

  let stockInCount = 0, stockInQty = 0, stockOutCount = 0, stockOutQty = 0;
  for (const m of adjustments) {
    if (m.type === 'STOCK_IN') {
      stockInCount += 1;
      stockInQty += m.quantity;
    } else {
      stockOutCount += 1;
      stockOutQty += m.quantity;
    }
  }

  res.json({
    from: fromDate.toISOString(),
    to: toDate.toISOString(),
    sales: { total: round2(salesAgg._sum.total || 0), count: salesAgg._count },
    purchases: { total: round2(purchasesAgg._sum.total || 0), count: purchasesAgg._count },
    adjustments: {
      stockIn: { count: stockInCount, quantity: stockInQty },
      stockOut: { count: stockOutCount, quantity: stockOutQty },
    },
  });
}

// Record a stock movement (STOCK_IN or STOCK_OUT) and atomically adjust the
// related item's quantity so the two never drift out of sync.
async function createMovement(req, res) {
  const { itemId, type, quantity, unitPrice, reference, note } = req.body;

  if (!itemId || !type || !quantity) {
    return res.status(400).json({ error: 'itemId, type and quantity are required' });
  }
  if (!['STOCK_IN', 'STOCK_OUT'].includes(type)) {
    return res.status(400).json({ error: 'type must be STOCK_IN or STOCK_OUT' });
  }
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return res.status(400).json({ error: 'quantity must be a positive number' });
  }

  const item = await prisma.item.findFirst({
    where: { id: itemId, ownerId: req.user.id },
  });
  if (!item) return res.status(404).json({ error: 'Item not found' });

  if (type === 'STOCK_OUT' && item.quantity < qty) {
    return res.status(400).json({ error: `Insufficient stock: only ${item.quantity} available` });
  }

  const delta = type === 'STOCK_IN' ? qty : -qty;

  const [movement, updatedItem] = await prisma.$transaction([
    prisma.movement.create({
      data: {
        itemId,
        userId: req.user.id,
        type,
        quantity: qty,
        unitPrice: unitPrice ?? 0,
        reference,
        note,
      },
    }),
    prisma.item.update({
      where: { id: itemId },
      data: { quantity: { increment: delta } },
    }),
  ]);

  res.status(201).json({ movement, item: updatedItem });
}

async function deleteMovement(req, res) {
  const movement = await prisma.movement.findFirst({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (!movement) return res.status(404).json({ error: 'Movement not found' });

  // Reverse the stock effect before deleting the record so quantities stay correct.
  const delta = movement.type === 'STOCK_IN' ? -movement.quantity : movement.quantity;

  await prisma.$transaction([
    prisma.item.update({ where: { id: movement.itemId }, data: { quantity: { increment: delta } } }),
    prisma.movement.delete({ where: { id: movement.id } }),
  ]);

  res.json({ message: 'Movement deleted and stock adjusted' });
}

module.exports = { listMovements, getMovementsSummary, createMovement, deleteMovement };
