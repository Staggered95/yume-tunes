import crypto from 'crypto';
import { logger } from '../utils/logger.js';

export default function verifyIngestKey(req, res, next) {
    const expected = process.env.INGEST_API_KEY;
    if (!expected) {
        logger.error('INGEST_API_KEY is not configured on the server');
        return res.status(503).json({ success: false, message: 'Ingestion endpoint not configured' });
    }

    const provided = req.get('x-ingest-key') || '';
    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');

    if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
        logger.warn({ ip: req.ip }, 'Rejected unauthorized ingest request');
        return res.status(401).json({ success: false, message: 'Invalid ingest key' });
    }

    next();
}