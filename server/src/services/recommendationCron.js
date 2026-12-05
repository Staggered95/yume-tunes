import cron from 'node-cron';
import { backfillUntaggedSongs } from './backfill_tags.js';
import { computeSongSimilarities, computeUserRecommendations } from './recommendationJobs.js';
import { sendEmail } from '../utils/sendEmail.js';
import { logger } from '../utils/logger.js';

async function notifyAdmin(subject, html) {
    const recipient = process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
    if (!recipient) return;

    try {
        await sendEmail({
            to: recipient,
            subject,
            html,
        });
    } catch (mailErr) {
        logger.error({ err: mailErr, subject, recipient }, 'Failed to send cron alert email');
    }
}

export function startRecommendationCrons() {
    // Every 4 hours: refresh personalized "For You" pools
    cron.schedule('0 */4 * * *', async () => {
        const start = Date.now();
        try {
            const rowCount = await computeUserRecommendations();
            const durationSec = Math.round((Date.now() - start) / 1000);
            logger.info({ rowCount, durationMs: Date.now() - start }, 'Cron user_recommendations completed');

            await notifyAdmin(
                `[YumeTunes] User Recommendations Refreshed (${rowCount} rows)`,
                `
                <div style="font-family: sans-serif; background: #1a1a2e; color: #e0e0e0; padding: 20px; border-radius: 8px; border: 1px solid #22c55e;">
                    <h2 style="color: #22c55e; margin-top: 0;">User Recommendations Updated</h2>
                    <p><strong>Rows Generated:</strong> ${rowCount}</p>
                    <p><strong>Duration:</strong> ${durationSec}s</p>
                </div>
                `
            );
        } catch (err) {
            logger.error({ err, durationMs: Date.now() - start }, 'Cron user_recommendations failed');
            await notifyAdmin(
                '[YumeTunes Cron Failed] User Recommendations',
                `
                <div style="font-family: sans-serif; background: #1a1a2e; color: #e0e0e0; padding: 20px; border-radius: 8px; border: 1px solid #ef4444;">
                    <h2 style="color: #ef4444; margin-top: 0;">User Recommendations Cron Failed</h2>
                    <p><strong>Error:</strong> ${err.message}</p>
                    <p><strong>Duration:</strong> ${Math.round((Date.now() - start) / 1000)}s</p>
                </div>
                `
            );
        }
    }, { timezone: 'Asia/Kolkata' });

    // Daily at 3:00 AM: tag newly added songs, then rebuild similarities if any were tagged
    cron.schedule('0 3 * * *', async () => {
        const start = Date.now();
        try {
            const tagged = await backfillUntaggedSongs();

            if (tagged > 0) {
                const similarityRows = await computeSongSimilarities();
                const durationSec = Math.round((Date.now() - start) / 1000);

                await notifyAdmin(
                    `[YumeTunes] Tagged ${tagged} new song${tagged === 1 ? '' : 's'}`,
                    `
                    <div style="font-family: sans-serif; background: #1a1a2e; color: #e0e0e0; padding: 20px; border-radius: 8px; border: 1px solid #9D5CFA;">
                        <h2 style="color: #ffffff; margin-top: 0;">Daily Tagging Batch Complete</h2>
                        <p><strong>New Songs Tagged:</strong> ${tagged}</p>
                        <p><strong>Similarity Pairs Rebuilt:</strong> ${similarityRows}</p>
                        <p><strong>Duration:</strong> ${durationSec}s</p>
                    </div>
                    `
                );
            }

            logger.info(
                { tagged, rebuiltSimilarities: tagged > 0, durationMs: Date.now() - start },
                'Cron daily tagging/similarity completed'
            );
        } catch (err) {
            const durationSec = Math.round((Date.now() - start) / 1000);
            logger.error({ err, durationMs: Date.now() - start }, 'Cron daily tagging/similarity failed');

            await notifyAdmin(
                '[YumeTunes Cron Failed] Daily Tagging / Similarity',
                `
                <div style="font-family: sans-serif; background: #1a1a2e; color: #e0e0e0; padding: 20px; border-radius: 8px; border: 1px solid #ef4444;">
                    <h2 style="color: #ef4444; margin-top: 0;">Daily Tagging Cron Failed</h2>
                    <p><strong>Error:</strong> ${err.message}</p>
                    <p><strong>Duration:</strong> ${durationSec}s</p>
                    <p style="color: #a0a0b0; font-size: 13px;">
                        Any completed batches are already saved. SSH in and run:<br/>
                        <code>docker exec -it yumetunes-api node src/services/backfill_tags.js</code>
                    </p>
                </div>
                `
            );
        }
    }, { timezone: 'Asia/Kolkata' });

    logger.info('Recommendation crons scheduled');
}