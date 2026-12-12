import cron from 'node-cron';
import { backfillUntaggedSongs } from './backfill_tags.js';
import { computeSongSimilarities, computeUserRecommendations } from './recommendationJobs.js';
import { runLyricsPipeline } from './lyricsJob.js';
import { sendEmail } from '../utils/sendEmail.js';
import { logger } from '../utils/logger.js';

async function notifyAdmin(subject, html) {
    if (process.env.NODE_ENV !== 'production') return;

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
    const isProd = process.env.NODE_ENV === 'production';

    // Every 4 hours: refresh personalized "For You" pools
    cron.schedule('0 */4 * * *', async () => {
        const start = Date.now();
        try {
            const rowCount = await computeUserRecommendations();
            const durationSec = Math.round((Date.now() - start) / 1000);
            logger.info({ rowCount, durationMs: Date.now() - start }, 'Cron user_recommendations completed');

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

    if (!isProd) {
        logger.info({ env: process.env.NODE_ENV }, 'Skipping AI crons (tagging & lyrics) outside production');
        return;
    }

    // Daily at 5:00 AM: tag newly added songs, then rebuild similarities if any were tagged
    cron.schedule('0 5 * * *', async () => {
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

    // Daily at 1:00 AM: retry missing LRCLIB entries + translate fetched Japanese lyrics
    cron.schedule('0 1 * * *', async () => {
        const start = Date.now();
        try {
            const stats = await runLyricsPipeline();
            const durationSec = Math.round((Date.now() - start) / 1000);

            const shouldNotify =
                stats.translated > 0 ||
                (stats.newlyNotFound > 0 && stats.totalNotFound >= 10);

            if (shouldNotify) {
                const missingNotice = stats.totalNotFound >= 10
                    ? `<p style="color: #f59e0b;"><strong>Missing Lyrics Queue:</strong> ${stats.totalNotFound} songs need manual review on the admin dashboard.</p>`
                    : '';

                await notifyAdmin(
                    `[YumeTunes] Lyrics Cron: ${stats.translated} translated${stats.totalNotFound >= 10 ? ` (${stats.totalNotFound} missing)` : ''}`,
                    `
                    <div style="font-family: sans-serif; background: #1a1a2e; color: #e0e0e0; padding: 20px; border-radius: 8px; border: 1px solid #9D5CFA;">
                        <h2 style="color: #ffffff; margin-top: 0;">Daily Lyrics Batch Complete</h2>
                        <p><strong>LRCLIB Retried / Fetched:</strong> ${stats.checked} / ${stats.fetched}</p>
                        <p><strong>Translated (JA -> Romaji + EN):</strong> ${stats.translated} (Failed: ${stats.failed})</p>
                        <p><strong>Newly Marked Not Found:</strong> ${stats.newlyNotFound} (Total Missing: ${stats.totalNotFound})</p>
                        ${missingNotice}
                        <p><strong>Duration:</strong> ${durationSec}s</p>
                    </div>
                    `
                );
            }

            logger.info({ ...stats, durationMs: Date.now() - start }, 'Cron daily lyrics completed');
        } catch (err) {
            const durationSec = Math.round((Date.now() - start) / 1000);
            logger.error({ err, durationMs: Date.now() - start }, 'Cron daily lyrics failed');

            await notifyAdmin(
                '[YumeTunes Cron Failed] Daily Lyrics Pipeline',
                `
                <div style="font-family: sans-serif; background: #1a1a2e; color: #e0e0e0; padding: 20px; border-radius: 8px; border: 1px solid #ef4444;">
                    <h2 style="color: #ef4444; margin-top: 0;">Daily Lyrics Cron Failed</h2>
                    <p><strong>Error:</strong> ${err.message}</p>
                    <p><strong>Duration:</strong> ${durationSec}s</p>
                    <p style="color: #a0a0b0; font-size: 13px;">
                        SSH in and run:<br/>
                        <code>docker exec -it yumetunes-api node src/services/lyricsJob.js</code>
                    </p>
                </div>
                `
            );
        }
    }, { timezone: 'Asia/Kolkata' });

    logger.info('Recommendation crons scheduled');
}