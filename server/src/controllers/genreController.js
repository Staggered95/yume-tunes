import { eq, desc, count } from 'drizzle-orm';
import { db } from '../config/db.js';
import { genres, songGenres } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const getGenreList = async (req, res) => {
    try {
        const rows = await db
            .select({
                genre: genres.name,
                track_count: count(songGenres.songId),
            })
            .from(genres)
            .leftJoin(songGenres, eq(genres.id, songGenres.genreId))
            .groupBy(genres.id, genres.name)
            .orderBy(desc(count(songGenres.songId)));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching genre list');
        res.status(500).json({ success: false, error: 'Database error' });
    }
};

export default { getGenreList };