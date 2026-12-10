import express from 'express';
import verifyIngestKey from '../middleware/verifyIngestKey.js';
import ingestUpload from '../middleware/ingestUpload.js';
import { checkExisting, ingestSong } from '../controllers/ingestController.js';

const router = express.Router();

router.use(verifyIngestKey);

router.post('/check', checkExisting);
router.post('/song', ingestUpload.single('audio_file'), ingestSong);

export default router;