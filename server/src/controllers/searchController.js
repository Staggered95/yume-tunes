import { eq, and, asc, ilike, max, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { songs, animes, artists, songGenres, genres } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const getGlobalSearch = async (req, res) => {
    const { q, genre, type } = req.query;

    if (!q) {
        return res.status(200).json({
            success: true,
            data: { songs: [], artists: [], animes: [] },
        });
    }

    const searchPattern = `%${q}%`;

    const songConditions = [ilike(songs.title, searchPattern)];
    if (genre) songConditions.push(eq(genres.name, genre));
    if (type) songConditions.push(eq(songs.songType, type));

    try {
        const songsQuery = db
            .select({
                id: songs.id,
                title: songs.title,
                song_type: songs.songType,
                file_path: songs.filePath,
                cover_path: songs.coverPath,
                lyrics: songs.lyrics,
                anime: animes.title,
                artist: artists.name,
                genres: sql`COALESCE(json_agg(${genres.name}) FILTER (WHERE ${genres.name} IS NOT NULL), '[]')`,
            })
            .from(songs)
            .innerJoin(animes, eq(songs.animeId, animes.id))
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .leftJoin(songGenres, eq(songs.id, songGenres.songId))
            .leftJoin(genres, eq(songGenres.genreId, genres.id))
            .where(and(...songConditions))
            .groupBy(songs.id, animes.title, artists.name)
            .orderBy(asc(songs.id))
            .limit(20);

        const artistsQuery = db
            .select({
                id: artists.id,
                name: artists.name,
                image: max(songs.coverPath),
            })
            .from(artists)
            .leftJoin(songs, eq(songs.artistId, artists.id))
            .where(ilike(artists.name, searchPattern))
            .groupBy(artists.id, artists.name)
            .limit(8);

        const animesQuery = db
            .select({
                id: animes.id,
                name: animes.title,
                image: max(songs.coverPath),
            })
            .from(animes)
            .leftJoin(songs, eq(songs.animeId, animes.id))
            .where(ilike(animes.title, searchPattern))
            .groupBy(animes.id, animes.title)
            .limit(8);

        const [songRows, artistRows, animeRows] = await Promise.all([
            songsQuery,
            artistsQuery,
            animesQuery,
        ]);

        res.status(200).json({
            success: true,
            data: {
                songs: songRows,
                artists: artistRows,
                animes: animeRows,
            },
        });
    } catch (err) {
        logger.error({ err, q, genre, type }, 'Global search error');
        res.status(500).json({ success: false, error: err.message });
    }
};

export default { getGlobalSearch };