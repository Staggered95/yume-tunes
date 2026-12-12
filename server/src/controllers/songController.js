import { eq, and, or, asc, ilike, inArray, exists, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import {
    songs,
    animes,
    artists,
    songGenres,
    genres,
    songLyrics,
} from '../models/schema.js';
import { logger } from '../utils/logger.js';

const getPagination = (req) => {
    const slim = req.query.slim === 'true' || req.query.slim === '1';
    const maxLimit = slim ? 500 : 100;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const rawLimit = parseInt(req.query.limit, 10) || 20;
    const limit = Math.min(Math.max(1, rawLimit), maxLimit);
    return { page, limit, offset: (page - 1) * limit, slim };
};

const createResponse = (rawRows, page, limit, offset) => {
    const total = rawRows.length > 0 ? Number(rawRows[0]._total_count) : (page === 1 ? 0 : null);
    const data = rawRows.map(({ _total_count, ...song }) => song);
    const hasMore = total !== null
        ? offset + data.length < total
        : data.length === limit;

    return {
        success: true,
        data,
        pagination: {
            currentPage: page,
            limit,
            ...(total !== null ? { total } : {}),
            hasMore,
        },
    };
};

const artistsSubquery = sql`COALESCE((
    SELECT json_agg(
        json_build_object(
            'id', a.id,
            'name', a.name,
            'name_native', a.name_native,
            'as_character', sa.as_character,
            'display_order', sa.display_order
        ) ORDER BY sa.display_order ASC
    )
    FROM song_artists sa
    JOIN artists a ON a.id = sa.artist_id
    WHERE sa.song_id = ${songs.id}
), '[]'::json)`;

const fetchSongs = ({ where, orderBy, limit, offset, slim = false }) => {
    const baseFields = {
        id: songs.id,
        title: songs.title,
        title_native: songs.titleNative,
        song_type: songs.songType,
        theme_type: songs.themeType,
        theme_sequence: songs.themeSequence,
        file_path: songs.filePath,
        cover_path: songs.coverPath,
        duration_seconds: songs.durationSeconds,
        season: songs.season,
        anime: animes.title,
        anime_english: animes.titleEnglish,
        anime_cover_path: animes.coverPath,
        artist: sql`COALESCE(${artists.name}, 'Unknown Artist')`,
        artists: artistsSubquery,
        _total_count: sql`COUNT(*) OVER()::int`,
    };

    if (slim) {
        const slimQuery = db
            .select(baseFields)
            .from(songs)
            .innerJoin(animes, eq(songs.animeId, animes.id))
            .leftJoin(artists, eq(songs.artistId, artists.id));

        return (where ? slimQuery.where(where) : slimQuery)
            .orderBy(...(orderBy || [asc(songs.id)]))
            .limit(limit)
            .offset(offset);
    }

    const fullQuery = db
        .select({
            ...baseFields,
            lyrics: sql`COALESCE(${songs.lyrics}, ${songLyrics.romaji}, ${songLyrics.ja})`,
            lyrics_languages: sql`CASE WHEN ${songLyrics.songId} IS NOT NULL THEN json_build_object(
                'ja', ${songLyrics.ja},
                'romaji', ${songLyrics.romaji},
                'en', ${songLyrics.en},
                'status', ${songLyrics.status}
            ) ELSE NULL END`,
            genres: sql`COALESCE(json_agg(DISTINCT ${genres.name}) FILTER (WHERE ${genres.name} IS NOT NULL), '[]'::json)`,
        })
        .from(songs)
        .innerJoin(animes, eq(songs.animeId, animes.id))
        .leftJoin(artists, eq(songs.artistId, artists.id))
        .leftJoin(songLyrics, eq(songs.id, songLyrics.songId))
        .leftJoin(songGenres, eq(songs.id, songGenres.songId))
        .leftJoin(genres, eq(songGenres.genreId, genres.id));

    return (where ? fullQuery.where(where) : fullQuery)
        .groupBy(
            songs.id,
            animes.title,
            animes.titleEnglish,
            animes.coverPath,
            artists.name,
            songLyrics.songId,
            songLyrics.ja,
            songLyrics.romaji,
            songLyrics.en,
            songLyrics.status
        )
        .orderBy(...(orderBy || [asc(songs.id)]))
        .limit(limit)
        .offset(offset);
};

const getSongById = async (req, res) => {
    const songId = Number(req.params.id);
    if (!Number.isInteger(songId) || songId <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid song ID' });
    }

    try {
        const rows = await db
            .select({
                id: songs.id,
                title: songs.title,
                title_native: songs.titleNative,
                song_type: songs.songType,
                theme_type: songs.themeType,
                theme_sequence: songs.themeSequence,
                file_path: songs.filePath,
                cover_path: songs.coverPath,
                lyrics: sql`COALESCE(${songs.lyrics}, ${songLyrics.romaji}, ${songLyrics.ja})`,
                lyrics_languages: sql`CASE WHEN ${songLyrics.songId} IS NOT NULL THEN json_build_object(
                    'ja', ${songLyrics.ja},
                    'romaji', ${songLyrics.romaji},
                    'en', ${songLyrics.en},
                    'status', ${songLyrics.status}
                ) ELSE NULL END`,
                duration_seconds: songs.durationSeconds,
                season: songs.season,
                anime: animes.title,
                anime_english: animes.titleEnglish,
                anime_cover_path: animes.coverPath,
                artist: sql`COALESCE(${artists.name}, 'Unknown Artist')`,
                artists: artistsSubquery,
                tags: sql`COALESCE((
                    SELECT json_agg(
                        json_build_object(
                            'id', t.id,
                            'name', t.name,
                            'category', t.category,
                            'weight', st.weight
                        ) ORDER BY st.weight DESC, t.name ASC
                    )
                    FROM song_tags st
                    JOIN tags t ON t.id = st.tag_id
                    WHERE st.song_id = ${songs.id}
                ), '[]'::json)`,
                genres: sql`COALESCE((
                    SELECT json_agg(g.name ORDER BY g.name ASC)
                    FROM song_genres sg
                    JOIN genres g ON g.id = sg.genre_id
                    WHERE sg.song_id = ${songs.id}
                ), '[]'::json)`,
            })
            .from(songs)
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .leftJoin(artists, eq(songs.artistId, artists.id))
            .leftJoin(songLyrics, eq(songs.id, songLyrics.songId))
            .where(eq(songs.id, songId))
            .limit(1);

        if (rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Song not found' });
        }

        res.status(200).json({ success: true, data: rows[0] });
    } catch (err) {
        logger.error({ err, songId }, 'Error fetching song by ID');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getAllSongs = async (req, res) => {
    const { page, limit, offset, slim } = getPagination(req);

    try {
        const rows = await fetchSongs({ limit, offset, slim });
        res.status(200).json(createResponse(rows, page, limit, offset));
    } catch (err) {
        logger.error({ err, page, limit }, 'Error fetching all songs');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSongsByAnime = async (req, res) => {
    const animeTitle = req.query.title || req.params.title;
    if (!animeTitle) {
        return res.status(400).json({ success: false, error: 'Missing anime title' });
    }
    const { page, limit, offset, slim } = getPagination(req);

    try {
        const rows = await fetchSongs({
            where: or(
                ilike(animes.title, animeTitle),
                ilike(animes.titleEnglish, animeTitle)
            ),
            limit,
            offset,
            slim,
        });
        res.status(200).json(createResponse(rows, page, limit, offset));
    } catch (err) {
        logger.error({ err, animeTitle, page, limit }, 'Error fetching songs by anime');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSongsByArtist = async (req, res) => {
    const artistName = req.query.name || req.params.name;
    if (!artistName) {
        return res.status(400).json({ success: false, error: 'Missing artist name' });
    }
    const { page, limit, offset, slim } = getPagination(req);

    try {
        const rows = await fetchSongs({
            where: or(
                ilike(artists.name, artistName),
                sql`EXISTS (
                    SELECT 1 FROM song_artists sa
                    JOIN artists a ON a.id = sa.artist_id
                    WHERE sa.song_id = ${songs.id} AND a.name ILIKE ${artistName}
                )`
            ),
            limit,
            offset,
            slim,
        });
        res.status(200).json(createResponse(rows, page, limit, offset));
    } catch (err) {
        logger.error({ err, artistName, page, limit }, 'Error fetching songs by artist');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSongsByGenre = async (req, res) => {
    const genreParam = req.query.genre;
    const genreArray = (Array.isArray(genreParam) ? genreParam : [genreParam]).filter(Boolean);
    if (genreArray.length === 0) {
        return res.status(400).json({ success: false, error: 'Missing genre parameter' });
    }
    const { page, limit, offset, slim } = getPagination(req);

    try {
        const rows = await fetchSongs({
            where: exists(
                db
                    .select({ one: sql`1` })
                    .from(songGenres)
                    .innerJoin(genres, eq(songGenres.genreId, genres.id))
                    .where(and(eq(songGenres.songId, songs.id), inArray(genres.name, genreArray)))
            ),
            limit,
            offset,
            slim,
        });
        res.status(200).json(createResponse(rows, page, limit, offset));
    } catch (err) {
        logger.error({ err, genreArray, page, limit }, 'Error fetching songs by genre');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getSearchResults = async (req, res) => {
    const { q, genre, tag, type } = req.query;
    const { page, limit, offset, slim } = getPagination(req);

    const conditions = [];

    if (q) {
        const pattern = `%${q}%`;
        conditions.push(
            or(
                ilike(songs.title, pattern),
                ilike(songs.titleNative, pattern),
                ilike(artists.name, pattern),
                ilike(animes.title, pattern),
                ilike(animes.titleEnglish, pattern),
                sql`EXISTS (
                    SELECT 1 FROM song_artists sa
                    JOIN artists a ON a.id = sa.artist_id
                    WHERE sa.song_id = ${songs.id}
                      AND (
                          a.name ILIKE ${pattern}
                          OR a.name_native ILIKE ${pattern}
                          OR sa.as_character ILIKE ${pattern}
                      )
                )`
            )
        );
    }

    if (genre) {
        conditions.push(
            exists(
                db
                    .select({ one: sql`1` })
                    .from(songGenres)
                    .innerJoin(genres, eq(songGenres.genreId, genres.id))
                    .where(and(eq(songGenres.songId, songs.id), eq(genres.name, genre)))
            )
        );
    }
    if (type) conditions.push(eq(songs.songType, type));
    if (tag) {
        conditions.push(
            sql`EXISTS (
                SELECT 1 FROM song_tags st
                JOIN tags t ON t.id = st.tag_id
                WHERE st.song_id = ${songs.id}
                  AND t.name ILIKE ${tag}
            )`
        );
    }

    const orderBy = tag
        ? [
              sql`(
                  SELECT st.weight
                  FROM song_tags st
                  JOIN tags t ON t.id = st.tag_id
                  WHERE st.song_id = ${songs.id}
                    AND t.name ILIKE ${tag}
                  LIMIT 1
              ) DESC NULLS LAST`,
              asc(songs.id),
          ]
        : [asc(songs.id)];

    try {
        const rows = await fetchSongs({
            where: conditions.length > 0 ? and(...conditions) : undefined,
            orderBy,
            limit,
            offset,
            slim,
        });
        res.status(200).json(createResponse(rows, page, limit, offset));
    } catch (err) {
        logger.error({ err, q, genre, tag, type, page, limit }, 'Song search error');
        res.status(500).json({ success: false, error: err.message });
    }
};

export default {
    getAllSongs,
    getSongById,
    getSongsByAnime,
    getSongsByArtist,
    getSongsByGenre,
    getSearchResults,
};