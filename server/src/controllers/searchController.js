import { eq, and, or, asc, ilike, max, exists, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import {
    songs,
    animes,
    artists,
    songGenres,
    genres,
} from '../models/schema.js';
import { isSlimRequest, getSongQueryConfig } from '../utils/songSelect.js';
import { logger } from '../utils/logger.js';

const getGlobalSearch = async (req, res) => {
    const { q, genre, type } = req.query;
    const slim = isSlimRequest(req);
    const { selectFields, groupByFields, withLyricsJoin } = getSongQueryConfig(slim);

    if (!q) {
        return res.status(200).json({
            success: true,
            data: { songs: [], artists: [], animes: [] },
        });
    }

    const searchPattern = `%${q}%`;

    const songConditions = [
        or(
            ilike(songs.title, searchPattern),
            ilike(songs.titleNative, searchPattern)
        ),
    ];
    if (genre) {
        songConditions.push(
            exists(
                db
                    .select({ one: sql`1` })
                    .from(songGenres)
                    .innerJoin(genres, eq(songGenres.genreId, genres.id))
                    .where(and(eq(songGenres.songId, songs.id), eq(genres.name, genre)))
            )
        );
    }
    if (type) {
        songConditions.push(
            or(eq(songs.songType, type), eq(songs.themeType, type))
        );
    }

    try {
        const songsQuery = slim
            ? db
                  .select(selectFields)
                  .from(songs)
                  .leftJoin(animes, eq(songs.animeId, animes.id))
                  .leftJoin(artists, eq(songs.artistId, artists.id))
                  .where(and(...songConditions))
                  .orderBy(asc(songs.id))
                  .limit(20)
            : withLyricsJoin(
                  db
                      .select({
                          ...selectFields,
                          genres: sql`COALESCE(json_agg(DISTINCT ${genres.name}) FILTER (WHERE ${genres.name} IS NOT NULL), '[]'::json)`,
                      })
                      .from(songs)
                      .leftJoin(animes, eq(songs.animeId, animes.id))
                      .leftJoin(artists, eq(songs.artistId, artists.id))
              )
                  .leftJoin(songGenres, eq(songs.id, songGenres.songId))
                  .leftJoin(genres, eq(songGenres.genreId, genres.id))
                  .where(and(...songConditions))
                  .groupBy(...groupByFields)
                  .orderBy(asc(songs.id))
                  .limit(20);

        const artistsQuery = db
            .select({
                id: artists.id,
                name: artists.name,
                name_native: artists.nameNative,
                image: sql`COALESCE(${artists.coverPath}, ${max(songs.coverPath)})`,
            })
            .from(artists)
            .leftJoin(songs, eq(songs.artistId, artists.id))
            .where(
                or(
                    ilike(artists.name, searchPattern),
                    ilike(artists.nameNative, searchPattern)
                )
            )
            .groupBy(artists.id, artists.name, artists.nameNative, artists.coverPath)
            .limit(8);

        const animesQuery = db
            .select({
                id: animes.id,
                name: animes.title,
                title_english: animes.titleEnglish,
                format: animes.format,
                release_year: animes.releaseYear,
                image: sql`COALESCE(${animes.coverPath}, ${max(songs.coverPath)})`,
            })
            .from(animes)
            .leftJoin(songs, eq(songs.animeId, animes.id))
            .where(
                or(
                    ilike(animes.title, searchPattern),
                    ilike(animes.titleEnglish, searchPattern)
                )
            )
            .groupBy(
                animes.id,
                animes.title,
                animes.titleEnglish,
                animes.format,
                animes.releaseYear,
                animes.coverPath
            )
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