import express from 'express';
import verifyIngestKey from '../middleware/verifyIngestKey.js';
import ingestUpload from '../middleware/ingestUpload.js';
import verifyToken from '../middleware/authMiddleware.js';
import authorizeRoles from '../middleware/authorizeRoles.js';
import { checkExisting, ingestSong } from '../controllers/ingestController.js';
import {
    searchAnimeForModerator,
    matchTrackForModerator,
    submitToQueue,
    listQueue,
    reviewQueueItem,
    deleteQueueItem,
    getApprovedQueueForCli,
    markQueueCompleted,
} from '../controllers/ingestQueueController.js';

const router = express.Router();

// === CLI WORKER ROUTES (x-ingest-key) ===
router.post('/check', verifyIngestKey, checkExisting);
router.post('/song', verifyIngestKey, ingestUpload.single('audio_file'), ingestSong);
router.get('/queue/approved', verifyIngestKey, getApprovedQueueForCli);
router.patch('/queue/:id/complete', verifyIngestKey, markQueueCompleted);

// === MODERATOR & ADMIN WEB ROUTES (JWT + Role) ===
router.get('/search-anime', verifyToken, authorizeRoles('moderator', 'admin'), searchAnimeForModerator);
router.post('/match-track', verifyToken, authorizeRoles('moderator', 'admin'), matchTrackForModerator);
router.post('/queue', verifyToken, authorizeRoles('moderator', 'admin'), submitToQueue);

// === ADMIN REVIEW ROUTES ===
router.get('/queue', verifyToken, authorizeRoles('admin'), listQueue);
router.patch('/queue/:id', verifyToken, authorizeRoles('admin'), reviewQueueItem);
router.delete('/queue/:id', verifyToken, authorizeRoles('admin'), deleteQueueItem);

export default router;