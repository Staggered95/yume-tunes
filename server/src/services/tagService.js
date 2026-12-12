import { query } from '../config/db.js';

export async function getPopularTags(limit = 15, excludeIds = []) {
    const { rows } = await query(
        `
        SELECT
            t.id,
            t.name,
            t.category,
            COUNT(st.song_id)::int AS track_count
        FROM public.tags t
        JOIN public.song_tags st ON st.tag_id = t.id
        WHERE NOT (t.id = ANY($1::int[]))
        GROUP BY t.id, t.name, t.category, t.base_weight
        ORDER BY (SUM(st.weight) * t.base_weight) DESC, COUNT(st.song_id) DESC
        LIMIT $2
        `,
        [excludeIds, limit]
    );
    return rows;
}

export async function getUserTopTags(userId, limit = 15) {
    if (!userId) return getPopularTags(limit);

    const { rows: personalized } = await query(
        `
        WITH user_songs AS (
            SELECT
                song_id,
                LEAST(COUNT(*), 10) * 1.0 AS signal
            FROM public.listening_history
            WHERE user_id = $1
              AND COALESCE(was_skipped, false) = false
            GROUP BY song_id

            UNION ALL

            SELECT
                song_id,
                3.0 AS signal
            FROM public.liked_songs
            WHERE user_id = $1
        ),
        aggregated_songs AS (
            SELECT song_id, SUM(signal) AS total_signal
            FROM user_songs
            GROUP BY song_id
        ),
        user_tag_scores AS (
            SELECT
                t.id,
                t.name,
                t.category,
                SUM(ag.total_signal * st.weight) * t.base_weight AS score
            FROM aggregated_songs ag
            JOIN public.song_tags st ON st.song_id = ag.song_id
            JOIN public.tags t ON t.id = st.tag_id
            GROUP BY t.id, t.name, t.category, t.base_weight
        ),
        tag_counts AS (
            SELECT tag_id, COUNT(*)::int AS track_count
            FROM public.song_tags
            GROUP BY tag_id
        )
        SELECT
            uts.id,
            uts.name,
            uts.category,
            COALESCE(tc.track_count, 0) AS track_count
        FROM user_tag_scores uts
        LEFT JOIN tag_counts tc ON tc.tag_id = uts.id
        WHERE COALESCE(tc.track_count, 0) >= 2
        ORDER BY uts.score DESC
        LIMIT $2
        `,
        [userId, limit]
    );

    if (personalized.length >= limit) {
        return personalized;
    }

    const existingIds = personalized.map((t) => t.id);
    const fallback = await getPopularTags(limit - personalized.length, existingIds);
    return [...personalized, ...fallback];
}

export async function getAllTags() {
    const { rows } = await query(
        `
        SELECT
            t.id,
            t.name,
            t.category,
            COUNT(st.song_id)::int AS track_count
        FROM public.tags t
        JOIN public.song_tags st ON st.tag_id = t.id
        GROUP BY t.id, t.name, t.category
        HAVING COUNT(st.song_id) > 0
        ORDER BY COUNT(st.song_id) DESC, t.name ASC
        `
    );
    return rows;
}