import express from 'express';
import tagController from '../controllers/tagController.js';

const router = express.Router();
router.get('/', tagController.getTagList);

export default router;