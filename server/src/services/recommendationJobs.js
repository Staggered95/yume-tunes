import 'dotenv/config';
import { pool } from '../config/db.js';
import { logger } from '../utils/logger.js';

export async function computeSongSimilarities() {
    const client = await pool.connect();
    const start = Date.now();
    try {
        await client.query('BEGIN');
        await client.query('TRUNCATE TABLE public.song_similarities');

        const { rowCount } = await client.query(`
      WITH weighted_tags AS (
          SELECT st.song_id, st.tag_id, (st.weight * t.base_weight) AS eff_weight
          FROM public.song_tags st
          JOIN public.tags t ON t.id = st.tag_id
      ),
      song_norms AS (
          SELECT song_id, SQRT(SUM(eff_weight * eff_weight)) AS norm
          FROM weighted_tags
          GROUP BY song_id
      ),
      dot_products AS (
          SELECT a.song_id, b.song_id AS similar_song_id, SUM(a.eff_weight * b.eff_weight) AS dot
          FROM weighted_tags a
          JOIN weighted_tags b
            ON a.tag_id = b.tag_id
           AND a.song_id <> b.song_id
          GROUP BY a.song_id, b.song_id
      ),
      scored AS (
          SELECT
              dp.song_id,
              dp.similar_song_id,
              (
                  (dp.dot / NULLIF(na.norm * nb.norm, 0))
                  + CASE WHEN s1.artist_id IS NOT NULL AND s1.artist_id = s2.artist_id THEN 0.12 ELSE 0.0 END
                  + CASE WHEN s1.anime_id  IS NOT NULL AND s1.anime_id  = s2.anime_id  THEN 0.08 ELSE 0.0 END
              )::REAL AS similarity_score
          FROM dot_products dp
          JOIN song_norms na ON na.song_id = dp.song_id
          JOIN song_norms nb ON nb.song_id = dp.similar_song_id
          JOIN public.songs s1 ON s1.id = dp.song_id
          JOIN public.songs s2 ON s2.id = dp.similar_song_id
      ),
      ranked AS (
          SELECT
              song_id,
              similar_song_id,
              similarity_score,
              ROW_NUMBER() OVER (PARTITION BY song_id ORDER BY similarity_score DESC) AS rn
          FROM scored
      )
      INSERT INTO public.song_similarities (song_id, similar_song_id, similarity_score)
      SELECT song_id, similar_song_id, similarity_score
      FROM ranked
      WHERE rn <= 20
    `);

        await client.query('COMMIT');
        logger.info({ rowCount, durationMs: Date.now() - start }, 'song_similarities updated');
        return rowCount;
    } catch (err) {
        await client.query('ROLLBACK');
        logger.error({ err, durationMs: Date.now() - start }, 'computeSongSimilarities failed');
        throw err;
    } finally {
        client.release();
    }
}

export async function computeUserRecommendations() {
    const client = await pool.connect();
    const start = Date.now();
    try {
        await client.query('BEGIN');
        await client.query('TRUNCATE TABLE public.user_recommendations');

        const { rowCount } = await client.query(`
      WITH user_interactions AS (
          SELECT
              lh.user_id,
              lh.song_id,
              (
                  CASE
                      WHEN lh.was_skipped = true
                        OR (lh.listened_seconds::float / NULLIF(lh.duration_seconds, 0)) < 0.25 THEN -2.0
                      WHEN (lh.listened_seconds::float / NULLIF(lh.duration_seconds, 0)) >= 0.80 THEN 3.0
                      WHEN (lh.listened_seconds::float / NULLIF(lh.duration_seconds, 0)) >= 0.40 THEN 1.0
                      ELSE 0.0
                  END
              ) * EXP(-0.05 * GREATEST(EXTRACT(EPOCH FROM (NOW() - lh.created_at)) / 86400.0, 0)) AS signal
          FROM public.listening_history lh

          UNION ALL

          SELECT
              ls.user_id,
              ls.song_id,
              5.0 * EXP(-0.015 * GREATEST(EXTRACT(EPOCH FROM (NOW() - ls.liked_at)) / 86400.0, 0)) AS signal
          FROM public.liked_songs ls

          UNION ALL

          SELECT
              p.user_id,
              ps.song_id,
              3.5 * EXP(-0.015 * GREATEST(EXTRACT(EPOCH FROM (NOW() - ps.added_at)) / 86400.0, 0)) AS signal
          FROM public.playlist_songs ps
          JOIN public.playlists p ON p.id = ps.playlist_id
      ),
      user_song_affinity AS (
          SELECT user_id, song_id, SUM(signal) AS net_signal
          FROM user_interactions
          GROUP BY user_id, song_id
      ),
      user_tag_profile AS (
          SELECT
              usa.user_id,
              st.tag_id,
              SUM(usa.net_signal * st.weight * t.base_weight) AS tag_score
          FROM user_song_affinity usa
          JOIN public.song_tags st ON st.song_id = usa.song_id
          JOIN public.tags t ON t.id = st.tag_id
          GROUP BY usa.user_id, st.tag_id
      ),
      user_tag_norms AS (
          SELECT user_id, SQRT(SUM(tag_score * tag_score)) AS norm
          FROM user_tag_profile
          GROUP BY user_id
      ),
      user_artist_profile AS (
          SELECT
              usa.user_id,
              s.artist_id,
              LEAST(GREATEST(SUM(usa.net_signal) / 10.0, -0.3), 0.35) AS artist_boost
          FROM user_song_affinity usa
          JOIN public.songs s ON s.id = usa.song_id
          WHERE s.artist_id IS NOT NULL
          GROUP BY usa.user_id, s.artist_id
      ),
      user_anime_profile AS (
          SELECT
              usa.user_id,
              s.anime_id,
              LEAST(GREATEST(SUM(usa.net_signal) / 12.0, -0.2), 0.25) AS anime_boost
          FROM user_song_affinity usa
          JOIN public.songs s ON s.id = usa.song_id
          WHERE s.anime_id IS NOT NULL
          GROUP BY usa.user_id, s.anime_id
      ),
      recent_cooldown AS (
          SELECT DISTINCT user_id, song_id
          FROM public.listening_history
          WHERE created_at >= NOW() - INTERVAL '3 days'
      ),
      candidate_scores AS (
          SELECT
              utp.user_id,
              st.song_id,
              (
                  SUM((utp.tag_score / NULLIF(utn.norm, 0)) * (st.weight * t.base_weight))
                  + COALESCE(uap.artist_boost, 0.0)
                  + COALESCE(uanp.anime_boost, 0.0)
              )::REAL AS affinity_score,
              CASE
                  WHEN COALESCE(uap.artist_boost, 0.0) >= 0.15 THEN 'artist+vibe'
                  WHEN COALESCE(uanp.anime_boost, 0.0) >= 0.12 THEN 'anime+vibe'
                  ELSE 'vibe-match'
              END AS reason
          FROM user_tag_profile utp
          JOIN user_tag_norms utn ON utn.user_id = utp.user_id
          JOIN public.song_tags st ON st.tag_id = utp.tag_id
          JOIN public.tags t ON t.id = st.tag_id
          JOIN public.songs s ON s.id = st.song_id
          LEFT JOIN user_artist_profile uap
            ON uap.user_id = utp.user_id AND uap.artist_id = s.artist_id
          LEFT JOIN user_anime_profile uanp
            ON uanp.user_id = utp.user_id AND uanp.anime_id = s.anime_id
          LEFT JOIN recent_cooldown rc
            ON rc.user_id = utp.user_id AND rc.song_id = st.song_id
          WHERE rc.song_id IS NULL
          GROUP BY utp.user_id, st.song_id, uap.artist_boost, uanp.anime_boost
      ),
      ranked AS (
          SELECT
              user_id,
              song_id,
              affinity_score,
              reason,
              ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY affinity_score DESC) AS rn
          FROM candidate_scores
          WHERE affinity_score > 0
      )
      INSERT INTO public.user_recommendations (user_id, song_id, affinity_score, reason)
      SELECT user_id, song_id, affinity_score, reason
      FROM ranked
      WHERE rn <= 50
    `);

        await client.query('COMMIT');
        logger.info({ rowCount, durationMs: Date.now() - start }, 'user_recommendations updated');
        return rowCount;
    } catch (err) {
        await client.query('ROLLBACK');
        logger.error({ err, durationMs: Date.now() - start }, 'computeUserRecommendations failed');
        throw err;
    } finally {
        client.release();
    }
}

// Run directly via CLI: node recommendationJobs.js
if (process.argv[1] === new URL(import.meta.url).pathname) {
    (async () => {
        await computeSongSimilarities();
        await computeUserRecommendations();
        await pool.end();
    })().catch((err) => {
        logger.error({ err }, 'Recommendation batch job failed');
        pool.end().finally(() => process.exit(1));
    });
}