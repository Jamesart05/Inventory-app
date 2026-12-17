const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { listMovements, getMovementsSummary, createMovement, deleteMovement } = require('../controllers/movement.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/summary', getMovementsSummary);
router.get('/', listMovements);
router.post('/', createMovement);
router.delete('/:id', deleteMovement);

module.exports = router;
