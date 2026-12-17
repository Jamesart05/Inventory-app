const express = require('express');
const { listSales, getSale, createSale } = require('../controllers/sale.controller');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.get('/', listSales);
router.get('/:id', getSale);
router.post('/', createSale);

module.exports = router;
