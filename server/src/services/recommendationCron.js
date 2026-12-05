import cron from 'node-cron';
import { backfillUntaggedSongs } from './backfill_tags.js';
import { computeSongSimilarities, computeUserRecommendations } from './recommendationJobs.js';
import { logger } from '../utils/logger.js';

export function startRecommendationCrons() {
    // Every 4 hours: refresh personalized "For You" pools
    cron.schedule('0 */4 * * *', async () => {
        const start = Date.now();
        try {
            await computeUserRecommendations();
            logger.info({ durationMs: Date.now() - start }, 'Cron user_recommendations completed');
        } catch (err) {
            logger.error({ err, durationMs: Date.now() - start }, 'Cron user_recommendations failed');
        }
    });

    // Daily at 3:00 AM: tag newly added songs, then rebuild similarities if any were tagged
    cron.schedule('0 3 * * *', async () => {
        const start = Date.now();
        try {
            const tagged = await backfillUntaggedSongs();
            if (tagged > 0) {
                await computeSongSimilarities();
            }
            logger.info(
                { tagged, rebuiltSimilarities: tagged > 0, durationMs: Date.now() - start },
                'Cron daily tagging/similarity completed'
            );
        } catch (err) {
            logger.error({ err, durationMs: Date.now() - start }, 'Cron daily tagging/similarity failed');
        }
    });

    logger.info('Recommendation crons scheduled');
}