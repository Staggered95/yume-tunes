import express from 'express';
import collectionController from '../controllers/collectionController.js';

const router = express.Router();

router.get('/', collectionController.getCollections);
router.get('/:slug', collectionController.getCollectionBySlug);

export default router;