import { eq, sql } from 'drizzle-orm';
import { songs, animes, artists, songLyrics } from '../models/schema.js';

export const songSelectFields = {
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
    artist: sql`COALESCE(${artists.name}, 'Unknown Artist')`,
    artists: sql`COALESCE((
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
    ), '[]'::json)`,
};

export const songGroupByFields = [
    songs.id,
    animes.title,
    animes.titleEnglish,
    artists.name,
    songLyrics.songId,
    songLyrics.ja,
    songLyrics.romaji,
    songLyrics.en,
    songLyrics.status,
];


export const songSlimSelectFields = {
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
    artist: sql`COALESCE(${artists.name}, 'Unknown Artist')`,
    artists: songSelectFields.artists,
};

export const songSlimGroupByFields = [
    songs.id,
    animes.title,
    animes.titleEnglish,
    artists.name,
];

export const isSlimRequest = (req) =>
    req.query?.slim === 'true' || req.query?.slim === '1';

export const getSongQueryConfig = (slim) => ({
    selectFields: slim ? songSlimSelectFields : songSelectFields,
    groupByFields: slim ? songSlimGroupByFields : songGroupByFields,
    withLyricsJoin: (query) =>
        slim ? query : query.leftJoin(songLyrics, eq(songs.id, songLyrics.songId)),
});