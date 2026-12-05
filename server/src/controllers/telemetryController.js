import { db } from '../config/db.js';
import { listeningHistory } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const logListenEvent = async (req, res) => {
    const userId = req.user.id;
    const { songID, listenedSeconds, durationSeconds, wasSkipped } = req.body;

    if (listenedSeconds < 5) {
        return res.status(200).json({ success: true, message: 'Ignored short listen' });
    }

    try {
        db.insert(listeningHistory)
            .values({
                userId,
                songId: Number(songID),
                listenedSeconds,
                durationSeconds,
                wasSkipped,
            })
            .catch((err) => logger.error({ err, userId, songID }, 'Telemetry DB error'));

        res.status(200).json({ success: true, message: 'Logged' });
    } catch (err) {
        logger.error({ err, userId, songID }, 'Telemetry error');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

export default { logListenEvent };