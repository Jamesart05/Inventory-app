const express = require('express');
const multer = require('multer');
const { requireAuth } = require('../middleware/auth');
const itemController = require('../controllers/item.controller');
const { importItems } = require('../controllers/import.controller');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const router = express.Router();

const itemController = require('../controllers/item.controller');
console.log('ITEM CONTROLLER LOADED:', itemController);

router.use(requireAuth);

router.get('/', itemController.listItems);
router.get('/:id', itemController.getItem);
router.post('/', itemController.createItem);
router.put('/:id', itemController.updateItem);
router.delete('/:id', itemController.deleteItem);
router.post('/import', upload.single('file'), importItems);

module.exports = router;
