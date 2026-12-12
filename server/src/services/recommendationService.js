import { query } from '../config/db.js';
import { logger } from '../utils/logger.js';

const SLIM_SONG_SELECT = `
    s.id,
    s.title,
    s.title_native,
    s.song_type,
    s.theme_type,
    s.theme_sequence,
    s.file_path,
    s.cover_path,
    s.duration_seconds,
    s.season,
    an.title AS anime,
    an.title_english AS anime_english,
    COALESCE(a.name, 'Unknown Artist') AS artist,
    COALESCE((
        SELECT json_agg(
            json_build_object(
                'id', sa_a.id,
                'name', sa_a.name,
                'name_native', sa_a.name_native,
                'as_character', sa.as_character,
                'display_order', sa.display_order
            ) ORDER BY sa.display_order ASC
        )
        FROM public.song_artists sa
        JOIN public.artists sa_a ON sa_a.id = sa.artist_id
        WHERE sa.song_id = s.id
    ), '[]'::json) AS artists
`;

const ENRICHED_SONG_SELECT = `
    ${SLIM_SONG_SELECT},
    COALESCE(s.lyrics, sl.romaji, sl.ja) AS lyrics,
    CASE WHEN sl.song_id IS NOT NULL THEN json_build_object(
        'ja', sl.ja,
        'romaji', sl.romaji,
        'en', sl.en,
        'status', sl.status
    ) ELSE NULL END AS lyrics_languages
`;

const getSelectParts = (slim) => ({
    songSelect: slim ? SLIM_SONG_SELECT : ENRICHED_SONG_SELECT,
    lyricsJoin: slim ? '' : 'LEFT JOIN public.song_lyrics sl ON sl.song_id = s.id',
});

export async function getColdStartFallback(userId, limit = 12, excludeSongIds = [], slim = false) {
    const { songSelect, lyricsJoin } = getSelectParts(slim);

    const { rows } = await query(
        `
    WITH popularity AS (
        SELECT
            s.id,
            s.artist_id,
            (
                COALESCE(lh_cnt.plays, 0) * 1.0
                + COALESCE(ls_cnt.likes, 0) * 3.0
                + 1.0
            ) * (0.80 + random() * 0.40) AS pop_score
        FROM public.songs s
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
        SELECT id, pop_score, ROW_NUMBER() OVER (PARTITION BY artist_id ORDER BY pop_score DESC) AS artist_rn
        FROM popularity
    ),
    top_picks AS (
        SELECT id, pop_score
        FROM artist_capped
        WHERE artist_rn <= 1
        ORDER BY pop_score DESC
        LIMIT $3
    )
    SELECT ${songSelect}
    FROM top_picks tp
    JOIN public.songs s ON s.id = tp.id
    LEFT JOIN public.artists a ON a.id = s.artist_id
    LEFT JOIN public.animes an ON an.id = s.anime_id
    ${lyricsJoin}
    ORDER BY tp.pop_score DESC
    `,
        [excludeSongIds, userId ?? null, limit]
    );

    logger.debug({ userId, requested: limit, returned: rows.length, slim }, 'Cold-start fallback served');
    return rows;
}

export async function getForYouRecommendations(userId, limit = 12, slim = false) {
    if (!userId) {
        return getColdStartFallback(null, limit, [], slim);
    }

    const { songSelect, lyricsJoin } = getSelectParts(slim);

    const { rows: personalized } = await query(
        `
    WITH jittered AS (
        SELECT
            s.id,
            s.artist_id,
            (ur.affinity_score * (0.85 + random() * 0.30)) AS live_score
        FROM public.user_recommendations ur
        JOIN public.songs s ON s.id = ur.song_id
        WHERE ur.user_id = $1
          AND NOT EXISTS (
              SELECT 1 FROM public.listening_history lh
              WHERE lh.user_id = ur.user_id
                AND lh.song_id = ur.song_id
                AND lh.created_at >= NOW() - INTERVAL '2 hours'
          )
    ),
    artist_capped AS (
        SELECT id, live_score, ROW_NUMBER() OVER (PARTITION BY artist_id ORDER BY live_score DESC) AS artist_rn
        FROM jittered
    ),
    top_picks AS (
        SELECT id, live_score
        FROM artist_capped
        WHERE artist_rn <= 1
        ORDER BY live_score DESC
        LIMIT $2
    )
    SELECT ${songSelect}
    FROM top_picks tp
    JOIN public.songs s ON s.id = tp.id
    LEFT JOIN public.artists a ON a.id = s.artist_id
    LEFT JOIN public.animes an ON an.id = s.anime_id
    ${lyricsJoin}
    ORDER BY tp.live_score DESC
    `,
        [userId, limit]
    );

    if (personalized.length >= limit) {
        logger.debug({ userId, personalizedCount: personalized.length, slim }, 'Personalized recommendations served');
        return personalized;
    }

    const existingIds = personalized.map((r) => r.id);
    const fallback = await getColdStartFallback(userId, limit - personalized.length, existingIds, slim);

    logger.debug(
        { userId, personalizedCount: personalized.length, fallbackCount: fallback.length, slim },
        'Hybrid recommendations served'
    );
    return [...personalized, ...fallback];
}

export async function getUpNextSongs(songId, userId = null, limit = 5, slim = false) {
    const { songSelect, lyricsJoin } = getSelectParts(slim);

    const { rows } = await query(
        `
    WITH picks AS (
        SELECT
            ss.similar_song_id AS id,
            ROUND(ss.similarity_score::numeric, 3) AS score,
            (ss.similarity_score * (0.90 + random() * 0.20)) AS rank_score
        FROM public.song_similarities ss
        WHERE ss.song_id = $1
          AND (
              $2::int IS NULL OR NOT EXISTS (
                  SELECT 1 FROM public.listening_history lh
                  WHERE lh.user_id = $2
                    AND lh.song_id = ss.similar_song_id
                    AND lh.created_at >= NOW() - INTERVAL '2 hours'
              )
          )
        ORDER BY rank_score DESC
        LIMIT $3
    )
    SELECT
        p.id AS song_id,
        ${songSelect},
        p.score
    FROM picks p
    JOIN public.songs s ON s.id = p.id
    LEFT JOIN public.artists a ON a.id = s.artist_id
    LEFT JOIN public.animes an ON an.id = s.anime_id
    ${lyricsJoin}
    ORDER BY p.rank_score DESC
    `,
        [songId, userId, limit]
    );

    logger.debug({ songId, userId, returned: rows.length, slim }, 'Up-next songs served');
    return rows;
}