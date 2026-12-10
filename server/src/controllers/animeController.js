import { eq, asc, count, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { animes, songs } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const createResponse = (rows, page, limit) => ({
    success: true,
    data: rows,
    pagination: {
        currentPage: page,
        limit,
        hasMore: rows.length === limit,
    },
});

const getAllAnime = async (req, res) => {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;

    try {
        const rows = await db
            .select({
                id: animes.id,
                title: animes.title,
                title_english: animes.titleEnglish,
                cover_path: animes.coverPath,
                format: animes.format,
                release_year: animes.releaseYear,
                series_slug: animes.seriesSlug,
                track_count: count(songs.id),
                collage_covers: sql`(
                    SELECT array_agg(cover_path)
                    FROM (
                        SELECT ${songs.coverPath}
                        FROM ${songs}
                        WHERE ${songs.animeId} = ${animes.id}
                          AND ${songs.coverPath} IS NOT NULL
                        LIMIT 4
                    ) sub
                )`,
            })
            .from(animes)
            .leftJoin(songs, eq(songs.animeId, animes.id))
            .groupBy(
                animes.id,
                animes.title,
                animes.titleEnglish,
                animes.coverPath,
                animes.format,
                animes.releaseYear,
                animes.seriesSlug
            )
            .orderBy(asc(animes.title))
            .limit(limit)
            .offset(offset);

        res.status(200).json(createResponse(rows, page, limit));
    } catch (err) {
        logger.error({ err, page, limit }, 'Error fetching all anime');
        res.status(500).json({ success: false, error: err.message });
    }
};

export default { getAllAnime };