import { eq, asc, count, ilike, sql } from 'drizzle-orm';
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
                track_count: count(songs.id),
                profile_pic: sql`(SELECT cover_path FROM songs WHERE artist_id = ${artists.id} LIMIT 1)`,
            })
            .from(artists)
            .leftJoin(songs, eq(songs.artistId, artists.id))
            .groupBy(artists.id, artists.name)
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
                title: animes.title,
                id: animes.id,
                anime_cover: sql`(SELECT cover_path FROM songs WHERE anime_id = ${animes.id} LIMIT 1)`,
            })
            .from(animes)
            .innerJoin(songs, eq(songs.animeId, animes.id))
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .where(ilike(artists.name, artistName))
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