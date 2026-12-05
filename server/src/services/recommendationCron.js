import cron from 'node-cron';
import { backfillUntaggedSongs } from './backfill_tags.js';
import { computeSongSimilarities, computeUserRecommendations } from './recommendationJobs.js';

export function startRecommendationCrons() {
  // Every 4 hours: refresh personalized "For You" pools
  cron.schedule('0 */4 * * *', async () => {
    try {
      await computeUserRecommendations();
    } catch (err) {
      console.error('❌ Cron user_recommendations failed:', err.message);
    }
  });

  // Daily at 3:00 AM: tag newly added songs, then rebuild similarities if any were tagged
  cron.schedule('0 3 * * *', async () => {
    try {
      const tagged = await backfillUntaggedSongs();
      if (tagged > 0) {
        await computeSongSimilarities();
      }
    } catch (err) {
      console.error('❌ Cron daily tagging/similarity failed:', err.message);
    }
  });

  console.log('🕒 Recommendation crons scheduled.');
}