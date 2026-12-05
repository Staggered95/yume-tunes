import { query } from '../config/db.js';
import { logger } from '../utils/logger.js';

export async function getColdStartFallback(userId, limit = 12, excludeSongIds = []) {
    const { rows } = await query(
        `
    WITH popularity AS (
        SELECT
            s.id, s.title, s.cover_path, s.lyrics, s.file_path,
            s.artist_id, a.name AS artist, an.title AS anime,
            (
                COALESCE(lh_cnt.plays, 0) * 1.0
                + COALESCE(ls_cnt.likes, 0) * 3.0
                + 1.0
            ) * (0.80 + random() * 0.40) AS pop_score
        FROM public.songs s
        LEFT JOIN public.artists a ON a.id = s.artist_id
        LEFT JOIN public.animes an ON an.id = s.anime_id
        LEFT JOIN (
            SELECT song_id, COUNT(*) AS plays
            FROM public.listening_history
            WHERE was_skipped = false
            GROUP BY song_id
        ) lh_cnt ON lh_cnt.song_id = s.id
        LEFT JOIN (
            SELECT song_id, COUNT(*) AS likes
            FROM public.liked_songs
            GROUP BY song_id
        ) ls_cnt ON ls_cnt.song_id = s.id
        WHERE NOT (s.id = ANY($1::int[]))
          AND (
              $2::int IS NULL OR NOT EXISTS (
                  SELECT 1 FROM public.listening_history lh
                  WHERE lh.user_id = $2
                    AND lh.song_id = s.id
                    AND lh.created_at >= NOW() - INTERVAL '2 hours'
              )
          )
    ),
    artist_capped AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY artist_id ORDER BY pop_score DESC) AS artist_rn
        FROM popularity
    )
    SELECT id, title, cover_path, lyrics, file_path, artist, anime
    FROM artist_capped
    WHERE artist_rn <= 1
    ORDER BY pop_score DESC
    LIMIT $3
    `,
        [excludeSongIds, userId ?? null, limit]
    );

    logger.debug({ userId, requested: limit, returned: rows.length }, 'Cold-start fallback served');
    return rows;
}

export async function getForYouRecommendations(userId, limit = 12) {
    if (!userId) {
        return getColdStartFallback(null, limit);
    }

    const { rows: personalized } = await query(
        `
    WITH jittered AS (
        SELECT
            s.id, s.title, s.cover_path, s.lyrics, s.file_path,
            s.artist_id, a.name AS artist, an.title AS anime,
            (ur.affinity_score * (0.85 + random() * 0.30)) AS live_score
        FROM public.user_recommendations ur
        JOIN public.songs s ON s.id = ur.song_id
        LEFT JOIN public.artists a ON a.id = s.artist_id
        LEFT JOIN public.animes an ON an.id = s.anime_id
        WHERE ur.user_id = $1
          AND NOT EXISTS (
              SELECT 1 FROM public.listening_history lh
              WHERE lh.user_id = ur.user_id
                AND lh.song_id = ur.song_id
                AND lh.created_at >= NOW() - INTERVAL '2 hours'
          )
    ),
    artist_capped AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY artist_id ORDER BY live_score DESC) AS artist_rn
        FROM jittered
    )
    SELECT id, title, cover_path, lyrics, file_path, artist, anime
    FROM artist_capped
    WHERE artist_rn <= 1
    ORDER BY live_score DESC
    LIMIT $2
    `,
        [userId, limit]
    );

    if (personalized.length >= limit) {
        logger.debug({ userId, personalizedCount: personalized.length }, 'Personalized recommendations served');
        return personalized;
    }

    const existingIds = personalized.map((r) => r.id);
    const fallback = await getColdStartFallback(userId, limit - personalized.length, existingIds);

    logger.debug(
        { userId, personalizedCount: personalized.length, fallbackCount: fallback.length },
        'Hybrid recommendations served'
    );
    return [...personalized, ...fallback];
}

export async function getUpNextSongs(songId, userId = null, limit = 5) {
    const { rows } = await query(
        `
    SELECT
        ss.similar_song_id AS song_id,
        s.title,
        a.name AS artist,
        an.title AS anime,
        ROUND(ss.similarity_score::numeric, 3) AS score
    FROM public.song_similarities ss
    JOIN public.songs s ON s.id = ss.similar_song_id
    LEFT JOIN public.artists a ON a.id = s.artist_id
    LEFT JOIN public.animes an ON an.id = s.anime_id
    WHERE ss.song_id = $1
      AND (
          $2::int IS NULL OR NOT EXISTS (
              SELECT 1 FROM public.listening_history lh
              WHERE lh.user_id = $2
                AND lh.song_id = ss.similar_song_id
                AND lh.created_at >= NOW() - INTERVAL '2 hours'
          )
      )
    ORDER BY (ss.similarity_score * (0.90 + random() * 0.20)) DESC
    LIMIT $3
    `,
        [songId, userId, limit]
    );

    logger.debug({ songId, userId, returned: rows.length }, 'Up-next songs served');
    return rows;
}