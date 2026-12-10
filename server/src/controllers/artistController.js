import { eq, or, asc, ilike, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { artists, songs, animes } from '../models/schema.js';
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

const getArtists = async (req, res) => {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;

    try {
        const rows = await db
            .select({
                id: artists.id,
                name: artists.name,
                name_native: artists.nameNative,
                track_count: sql`(
                    SELECT COUNT(DISTINCT s.id)::int
                    FROM songs s
                    LEFT JOIN song_artists sa ON sa.song_id = s.id
                    WHERE s.artist_id = ${artists.id} OR sa.artist_id = ${artists.id}
                )`,
                profile_pic: sql`COALESCE(
                    ${artists.coverPath},
                    (
                        SELECT s.cover_path
                        FROM songs s
                        LEFT JOIN song_artists sa ON sa.song_id = s.id
                        WHERE (s.artist_id = ${artists.id} OR sa.artist_id = ${artists.id})
                          AND s.cover_path IS NOT NULL
                        LIMIT 1
                    )
                )`,
            })
            .from(artists)
            .orderBy(asc(artists.name))
            .limit(limit)
            .offset(offset);

        res.status(200).json(createResponse(rows, page, limit));
    } catch (err) {
        logger.error({ err, page, limit }, 'Error fetching artists');
        res.status(500).json({ success: false, error: 'Internal Server Error' });
    }
};

const getArtistDetails = async (req, res) => {
    const artistName = req.params.name;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;

    try {
        const rows = await db
            .selectDistinct({
                id: animes.id,
                title: animes.title,
                title_english: animes.titleEnglish,
                format: animes.format,
                release_year: animes.releaseYear,
                anime_cover: sql`COALESCE(
                    ${animes.coverPath},
                    (SELECT cover_path FROM songs WHERE anime_id = ${animes.id} AND cover_path IS NOT NULL LIMIT 1)
                )`,
            })
            .from(animes)
            .innerJoin(songs, eq(songs.animeId, animes.id))
            .leftJoin(artists, eq(songs.artistId, artists.id))
            .where(
                or(
                    ilike(artists.name, artistName),
                    sql`EXISTS (
                        SELECT 1 FROM song_artists sa
                        JOIN artists a ON a.id = sa.artist_id
                        WHERE sa.song_id = ${songs.id} AND a.name ILIKE ${artistName}
                    )`
                )
            )
            .orderBy(asc(animes.title))
            .limit(limit)
            .offset(offset);

        res.status(200).json({
            success: true,
            data: {
                featuredAnimes: rows,
            },
            pagination: {
                currentPage: page,
                limit,
                hasMore: rows.length === limit,
            },
        });
    } catch (err) {
        logger.error({ err, artistName, page, limit }, 'Error fetching artist details');
        res.status(500).json({ success: false, error: err.message });
    }
};

export default { getArtists, getArtistDetails };