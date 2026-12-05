import { eq, and, or, asc, ilike, inArray, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { songs, animes, artists, songGenres, genres } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const getPagination = (req) => {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    return { page, limit, offset: (page - 1) * limit };
};

const createResponse = (rows, page, limit) => ({
    success: true,
    data: rows,
    pagination: {
        currentPage: page,
        limit,
        hasMore: rows.length === limit,
    },
});

const fetchSongs = ({ where, limit, offset }) => {
    const baseQuery = db
        .select({
            id: songs.id,
            title: songs.title,
            song_type: songs.songType,
            file_path: songs.filePath,
            cover_path: songs.coverPath,
            lyrics: songs.lyrics,
            duration_seconds: songs.durationSeconds,
            season: songs.season,
            anime: animes.title,
            artist: artists.name,
            genres: sql`COALESCE(json_agg(${genres.name}) FILTER (WHERE ${genres.name} IS NOT NULL), '[]')`,
        })
        .from(songs)
        .innerJoin(animes, eq(songs.animeId, animes.id))
        .innerJoin(artists, eq(songs.artistId, artists.id))
        .leftJoin(songGenres, eq(songs.id, songGenres.songId))
        .leftJoin(genres, eq(songGenres.genreId, genres.id));

    return (where ? baseQuery.where(where) : baseQuery)
        .groupBy(songs.id, animes.title, artists.name)
        .orderBy(asc(songs.id))
        .limit(limit)
        .offset(offset);
};

const getAllSongs = async (req, res) => {
    const { page, limit, offset } = getPagination(req);

    try {
        const rows = await fetchSongs({ limit, offset });
        res.status(200).json(createResponse(rows, page, limit));
    } catch (err) {
        logger.error({ err, page, limit }, 'Error fetching all songs');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSongsByAnime = async (req, res) => {
    const animeTitle = req.params.title;
    const { page, limit, offset } = getPagination(req);

    try {
        const rows = await fetchSongs({
            where: ilike(animes.title, animeTitle),
            limit,
            offset,
        });
        res.status(200).json(createResponse(rows, page, limit));
    } catch (err) {
        logger.error({ err, animeTitle, page, limit }, 'Error fetching songs by anime');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSongsByArtist = async (req, res) => {
    const artistName = req.params.name;
    const { page, limit, offset } = getPagination(req);

    try {
        const rows = await fetchSongs({
            where: ilike(artists.name, artistName),
            limit,
            offset,
        });
        res.status(200).json(createResponse(rows, page, limit));
    } catch (err) {
        logger.error({ err, artistName, page, limit }, 'Error fetching songs by artist');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSongsByGenre = async (req, res) => {
    const genreParam = req.query.genre;
    const genreArray = Array.isArray(genreParam) ? genreParam : [genreParam];
    const { page, limit, offset } = getPagination(req);

    try {
        const rows = await fetchSongs({
            where: inArray(genres.name, genreArray),
            limit,
            offset,
        });
        res.status(200).json(createResponse(rows, page, limit));
    } catch (err) {
        logger.error({ err, genreArray, page, limit }, 'Error fetching songs by genre');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSearchResults = async (req, res) => {
    const { q, genre, type } = req.query;
    const { page, limit, offset } = getPagination(req);

    const conditions = [];

    if (q) {
        const pattern = `%${q}%`;
        conditions.push(
            or(
                ilike(songs.title, pattern),
                ilike(artists.name, pattern),
                ilike(animes.title, pattern)
            )
        );
    }

    if (genre) conditions.push(eq(genres.name, genre));
    if (type) conditions.push(eq(songs.songType, type));

    try {
        const rows = await fetchSongs({
            where: conditions.length > 0 ? and(...conditions) : undefined,
            limit,
            offset,
        });
        res.status(200).json(createResponse(rows, page, limit));
    } catch (err) {
        logger.error({ err, q, genre, type, page, limit }, 'Song search error');
        res.status(500).json({ success: false, error: err.message });
    }
};

export default {
    getAllSongs,
    getSongsByAnime,
    getSongsByArtist,
    getSongsByGenre,
    getSearchResults,
};