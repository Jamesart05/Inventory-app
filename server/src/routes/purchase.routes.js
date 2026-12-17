const express = require('express');
const { listPurchases, getPurchase, createPurchase } = require('../controllers/purchase.controller');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.get('/', listPurchases);
router.get('/:id', getPurchase);
router.post('/', createPurchase);

module.exports = router;
