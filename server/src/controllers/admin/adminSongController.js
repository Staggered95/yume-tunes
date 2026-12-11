import path from 'node:path';
import fs from 'node:fs/promises';
import { eq, asc, desc, sql, and, or, ilike, isNull } from 'drizzle-orm';
import { v2 as cloudinary } from 'cloudinary';
import { db } from '../../config/db.js';
import {
    songs,
    artists,
    animes,
    genres,
    songGenres,
    songArtists,
    songLyrics,
} from '../../models/schema.js';
import { trimAudioFile, shiftLrcTimestamps } from '../../utils/audioTrimmer.js';
import { deleteMedia } from '../../utils/mediaManager.js';
import { logger } from '../../utils/logger.js';

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

async function uploadCoverToCloudinary(file, optimize = false) {
    const folder = process.env.NODE_ENV === 'production' ? 'covers' : 'dev_covers';
    const baseName = file.originalname.split('.')[0].replace(/\s+/g, '_');
    const options = {
        folder,
        public_id: `${baseName}_${Date.now()}`,
        ...(optimize && {
            format: 'webp',
            transformation: [
                { width: 800, height: 800, crop: 'limit' },
                { quality: 'auto' },
            ],
        }),
    };

    const result = await cloudinary.uploader.upload(file.path, options);
    await deleteMedia(file.path);
    return result.secure_url;
}

async function deleteCoverIfUnused(coverPath) {
    if (!coverPath) return false;
    const [[otherSong], [otherAnime]] = await Promise.all([
        db.select({ id: songs.id }).from(songs).where(eq(songs.coverPath, coverPath)).limit(1),
        db.select({ id: animes.id }).from(animes).where(eq(animes.coverPath, coverPath)).limit(1),
    ]);
    if (!otherSong && !otherAnime) {
        await deleteMedia(coverPath);
        return true;
    }
    return false;
}

function parseArtistsInput(body) {
    if (body.artists) {
        try {
            const parsed = typeof body.artists === 'string' ? JSON.parse(body.artists) : body.artists;
            if (Array.isArray(parsed)) {
                const cleaned = parsed
                    .map((a) => ({
                        name: (typeof a === 'string' ? a : a?.name || '').trim(),
                        as_character: (typeof a === 'object' ? a?.as_character || '' : '').trim() || null,
                    }))
                    .filter((a) => a.name.length > 0);
                if (cleaned.length > 0) return cleaned;
            }
        } catch {
            // Fall through to artist_name
        }
    }
    if (body.artist_name?.trim()) {
        return [{ name: body.artist_name.trim(), as_character: null }];
    }
    return [];
}


export const getAllSongs = async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const search = (req.query.search || '').trim();
    const filter = (req.query.filter || 'all').trim();

    try {
        const conditions = [];

        if (search) {
            const pattern = `%${search}%`;
            conditions.push(
                or(
                    ilike(songs.title, pattern),
                    ilike(songs.titleNative, pattern),
                    ilike(animes.title, pattern),
                    ilike(animes.titleEnglish, pattern),
                    ilike(artists.name, pattern),
                    sql`EXISTS (
                        SELECT 1 FROM song_artists sa
                        JOIN artists a ON a.id = sa.artist_id
                        WHERE sa.song_id = songs.id AND a.name ILIKE ${pattern}
                    )`
                )
            );
        }

        switch (filter) {
            case 'no_lyrics':
                conditions.push(
                    sql`(songs.lyrics IS NULL OR btrim(songs.lyrics) = '')
                        AND (song_lyrics.ja IS NULL OR btrim(song_lyrics.ja) = '')
                        AND (song_lyrics.romaji IS NULL OR btrim(song_lyrics.romaji) = '')
                        AND (song_lyrics.en IS NULL OR btrim(song_lyrics.en) = '')`
                );
                break;
            case 'lyrics_pending':
                conditions.push(eq(songLyrics.status, 'pending_fetch'));
                break;
            case 'lyrics_failed':
                conditions.push(eq(songLyrics.status, 'not_found'));
                break;
            case 'no_cover':
                conditions.push(sql`(songs.cover_path IS NULL OR btrim(songs.cover_path) = '')`);
                break;
            case 'no_anime':
                conditions.push(isNull(songs.animeId));
                break;
            case 'no_duration':
                conditions.push(sql`(songs.duration_seconds IS NULL OR songs.duration_seconds <= 0)`);
                break;
            case 'legacy':
                conditions.push(isNull(songs.animethemesId));
                break;
            default:
                break;
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const [countResult, rows] = await Promise.all([
            db
                .select({ total: sql`COUNT(*)::int` })
                .from(songs)
                .leftJoin(artists, eq(songs.artistId, artists.id))
                .leftJoin(animes, eq(songs.animeId, animes.id))
                .leftJoin(songLyrics, eq(songs.id, songLyrics.songId))
                .where(whereClause),
            db
                .select({
                    id: songs.id,
                    title: songs.title,
                    title_native: songs.titleNative,
                    file_path: songs.filePath,
                    cover_path: songs.coverPath,
                    song_type: songs.songType,
                    theme_type: songs.themeType,
                    theme_sequence: songs.themeSequence,
                    duration_seconds: songs.durationSeconds,
                    lyrics: sql`COALESCE(${songs.lyrics}, ${songLyrics.romaji}, ${songLyrics.ja})`,
                    lyrics_ja: songLyrics.ja,
                    lyrics_romaji: songLyrics.romaji,
                    lyrics_en: songLyrics.en,
                    lyrics_status: songLyrics.status,
                    artist: sql`COALESCE(${artists.name}, 'Unknown Artist')`,
                    artists: sql`COALESCE((
                        SELECT json_agg(
                            json_build_object(
                                'id', a.id,
                                'name', a.name,
                                'as_character', sa.as_character,
                                'display_order', sa.display_order
                            ) ORDER BY sa.display_order ASC
                        )
                        FROM song_artists sa
                        JOIN artists a ON a.id = sa.artist_id
                        WHERE sa.song_id = songs.id
                    ), '[]'::json)`,
                    genre: sql`(
                        SELECT g.name
                        FROM song_genres sg
                        JOIN genres g ON g.id = sg.genre_id
                        WHERE sg.song_id = songs.id
                        LIMIT 1
                    )`,
                    anime: animes.title,
                })
                .from(songs)
                .leftJoin(artists, eq(songs.artistId, artists.id))
                .leftJoin(animes, eq(songs.animeId, animes.id))
                .leftJoin(songLyrics, eq(songs.id, songLyrics.songId))
                .where(whereClause)
                .orderBy(desc(songs.id))
                .limit(limit)
                .offset(offset),
        ]);

        const total = countResult[0]?.total || 0;

        res.status(200).json({
            success: true,
            data: rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    } catch (err) {
        logger.error({ err }, 'Error fetching all songs');
        res.status(500).json({ success: false, message: 'Server error fetching songs' });
    }
};

export const addSong = async (req, res) => {
    const { title, anime_title, song_type, duration_seconds, genre } = req.body;
    const artistList = parseArtistsInput(req.body);

    if (!title?.trim() || artistList.length === 0) {
        return res.status(400).json({ success: false, message: 'Title and at least one artist are required' });
    }

    try {
        const audioPath = `/audio/${req.files['audio_file'][0].filename}`;
        let coverPath = null;

        if (req.files?.['cover_image']) {
            coverPath = await uploadCoverToCloudinary(req.files['cover_image'][0], true);
        }

        const newSongId = await db.transaction(async (tx) => {
            const resolvedArtists = [];
            for (const entry of artistList) {
                const [artist] = await tx
                    .insert(artists)
                    .values({ name: entry.name })
                    .onConflictDoUpdate({ target: artists.name, set: { name: entry.name } })
                    .returning({ id: artists.id });
                resolvedArtists.push({ id: artist.id, as_character: entry.as_character });
            }

            const primaryArtistId = resolvedArtists[0].id;

            let animeId = null;
            if (anime_title?.trim()) {
                const [anime] = await tx
                    .insert(animes)
                    .values({ title: anime_title.trim(), artistId: primaryArtistId })
                    .onConflictDoUpdate({ target: animes.title, set: { title: anime_title.trim() } })
                    .returning({ id: animes.id });
                animeId = anime.id;
            }

            const [song] = await tx
                .insert(songs)
                .values({
                    title: title.trim(),
                    artistId: primaryArtistId,
                    animeId,
                    filePath: audioPath,
                    coverPath,
                    songType: song_type,
                    durationSeconds: duration_seconds ? Number(duration_seconds) : null,
                })
                .returning({ id: songs.id });

            for (let i = 0; i < resolvedArtists.length; i++) {
                await tx
                    .insert(songArtists)
                    .values({
                        songId: song.id,
                        artistId: resolvedArtists[i].id,
                        asCharacter: resolvedArtists[i].as_character,
                        displayOrder: i + 1,
                    })
                    .onConflictDoNothing();
            }

            await tx
                .insert(songLyrics)
                .values({ songId: song.id, status: 'pending_fetch', fetchAttempts: 0 })
                .onConflictDoNothing();

            if (genre?.trim()) {
                const cleanGenre = genre.trim();
                const [genreRow] = await tx
                    .insert(genres)
                    .values({ name: cleanGenre })
                    .onConflictDoUpdate({ target: genres.name, set: { name: cleanGenre } })
                    .returning({ id: genres.id });

                await tx.insert(songGenres).values({ songId: song.id, genreId: genreRow.id });
            }

            return song.id;
        });

        logger.info({ songId: newSongId, title, adminId: req.user?.id }, 'Song added');
        res.status(201).json({ success: true, message: 'Song added successfully' });
    } catch (err) {
        logger.error({ err, title }, 'Error adding song');
        res.status(500).json({ success: false, message: 'Server error saving song' });
    }
};

export const updateSong = async (req, res) => {
    const songId = Number(req.params.id);
    const { title, anime_title, song_type, duration_seconds, genre } = req.body;
    const artistList = parseArtistsInput(req.body);

    if (!title?.trim() || artistList.length === 0) {
        return res.status(400).json({ success: false, message: 'Title and at least one artist are required' });
    }

    try {
        const [currentSong] = await db
            .select({ filePath: songs.filePath, coverPath: songs.coverPath })
            .from(songs)
            .where(eq(songs.id, songId));

        if (!currentSong) {
            return res.status(404).json({ success: false, message: 'Song not found' });
        }

        let audioPath = currentSong.filePath;
        let coverPath = currentSong.coverPath;

        if (req.files?.['audio_file']) {
            audioPath = `/audio/${req.files['audio_file'][0].filename}`;
            await deleteMedia(currentSong.filePath);
        }

        if (req.files?.['cover_image']) {
            coverPath = await uploadCoverToCloudinary(req.files['cover_image'][0], false);
        }

        await db.transaction(async (tx) => {
            const resolvedArtists = [];
            for (const entry of artistList) {
                const [artist] = await tx
                    .insert(artists)
                    .values({ name: entry.name })
                    .onConflictDoUpdate({ target: artists.name, set: { name: entry.name } })
                    .returning({ id: artists.id });
                resolvedArtists.push({ id: artist.id, as_character: entry.as_character });
            }

            const primaryArtistId = resolvedArtists[0].id;

            let animeId = null;
            if (anime_title?.trim()) {
                const [anime] = await tx
                    .insert(animes)
                    .values({ title: anime_title.trim(), artistId: primaryArtistId })
                    .onConflictDoUpdate({ target: animes.title, set: { title: anime_title.trim() } })
                    .returning({ id: animes.id });
                animeId = anime.id;
            }

            await tx
                .update(songs)
                .set({
                    title: title.trim(),
                    artistId: primaryArtistId,
                    animeId,
                    filePath: audioPath,
                    coverPath,
                    songType: song_type,
                    durationSeconds: duration_seconds ? Number(duration_seconds) : null,
                })
                .where(eq(songs.id, songId));

            await tx.delete(songArtists).where(eq(songArtists.songId, songId));
            for (let i = 0; i < resolvedArtists.length; i++) {
                await tx
                    .insert(songArtists)
                    .values({
                        songId,
                        artistId: resolvedArtists[i].id,
                        asCharacter: resolvedArtists[i].as_character,
                        displayOrder: i + 1,
                    })
                    .onConflictDoNothing();
            }

            await tx.delete(songGenres).where(eq(songGenres.songId, songId));

            if (genre?.trim()) {
                const cleanGenre = genre.trim();
                const [genreRow] = await tx
                    .insert(genres)
                    .values({ name: cleanGenre })
                    .onConflictDoUpdate({ target: genres.name, set: { name: cleanGenre } })
                    .returning({ id: genres.id });

                await tx.insert(songGenres).values({ songId, genreId: genreRow.id });
            }
        });

        if (req.files?.['cover_image'] && currentSong.coverPath && currentSong.coverPath !== coverPath) {
            await deleteCoverIfUnused(currentSong.coverPath);
        }

        logger.info({ songId, title, adminId: req.user?.id }, 'Song updated');
        res.status(200).json({ success: true, message: 'Song updated successfully' });
    } catch (err) {
        logger.error({ err, songId }, 'Error updating song');
        res.status(500).json({ success: false, message: 'Server error updating song' });
    }
};

export const deleteSong = async (req, res) => {
    const songId = Number(req.params.id);

    try {
        const [currentSong] = await db
            .select({ filePath: songs.filePath, coverPath: songs.coverPath })
            .from(songs)
            .where(eq(songs.id, songId));

        if (!currentSong) {
            return res.status(404).json({ success: false, message: 'Song not found' });
        }

        await db.delete(songs).where(eq(songs.id, songId));

        let shouldDeleteCover = false;
        if (currentSong.coverPath) {
            const [[otherSong], [otherAnime]] = await Promise.all([
                db.select({ id: songs.id }).from(songs).where(eq(songs.coverPath, currentSong.coverPath)).limit(1),
                db.select({ id: animes.id }).from(animes).where(eq(animes.coverPath, currentSong.coverPath)).limit(1),
            ]);
            shouldDeleteCover = !otherSong && !otherAnime;
        }

        const [, deletedCover] = await Promise.all([
            deleteMedia(currentSong.filePath),
            deleteCoverIfUnused(currentSong.coverPath),
        ]);

        logger.info({ songId, deletedCover: shouldDeleteCover, adminId: req.user?.id }, 'Song deleted');
        res.status(200).json({ success: true, message: 'Song and associated files deleted' });
    } catch (err) {
        logger.error({ err, songId }, 'Error deleting song');
        res.status(500).json({ success: false, message: 'Server error deleting song' });
    }
};

export const updateLyrics = async (req, res) => {
    const songId = Number(req.params.id);
    const { lyrics, ja, romaji, en } = req.body;

    try {
        await db.transaction(async (tx) => {
            const hasMulti = ja !== undefined || romaji !== undefined || en !== undefined;
            const legacyLyrics = lyrics !== undefined ? lyrics : (romaji ?? ja ?? undefined);

            if (legacyLyrics !== undefined) {
                await tx.update(songs).set({ lyrics: legacyLyrics }).where(eq(songs.id, songId));
            }

            if (hasMulti) {
                const status = ja?.trim() && !romaji?.trim() && !en?.trim()
                    ? 'fetched_ja'
                    : 'completed';

                const setFields = { status };
                if (ja !== undefined) setFields.ja = ja;
                if (romaji !== undefined) setFields.romaji = romaji;
                if (en !== undefined) setFields.en = en;

                await tx
                    .insert(songLyrics)
                    .values({
                        songId,
                        ja: ja ?? null,
                        romaji: romaji ?? null,
                        en: en ?? null,
                        status,
                        fetchAttempts: 0,
                    })
                    .onConflictDoUpdate({
                        target: songLyrics.songId,
                        set: setFields,
                    });
            } else if (lyrics !== undefined) {
                const status = lyrics?.trim() ? 'completed' : 'not_found';
                await tx
                    .insert(songLyrics)
                    .values({
                        songId,
                        ja: null,
                        romaji: lyrics?.trim() || null,
                        en: null,
                        status,
                        fetchAttempts: 0,
                    })
                    .onConflictDoUpdate({
                        target: songLyrics.songId,
                        set: { status },
                    });
            }
        });

        res.status(200).json({ success: true, message: 'Lyrics updated successfully' });
    } catch (err) {
        logger.error({ err, songId }, 'Error updating lyrics');
        res.status(500).json({ success: false, message: 'Server error updating lyrics' });
    }
};

export const autoGenerateLyrics = async (req, res) => {
    const { title, artist } = req.query;

    if (!title || !artist) {
        return res.status(400).json({ success: false, message: 'Title and artist are required' });
    }

    try {
        const searchUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`;
        const response = await fetch(searchUrl, {
            headers: { 'User-Agent': 'YumeTunes/1.0 (Admin Panel)' },
        });
        const data = await response.json();

        if (!data || data.length === 0) {
            return res.status(404).json({ success: false, message: 'No lyrics found on LRCLIB for this track.' });
        }

        const lyricsToReturn = data[0].syncedLyrics || data[0].plainLyrics;
        if (!lyricsToReturn) {
            return res.status(404).json({ success: false, message: 'Track found, but no lyrics available.' });
        }

        res.status(200).json({ success: true, lyrics: lyricsToReturn });
    } catch (err) {
        logger.error({ err, title, artist }, 'Error fetching from LRCLIB');
        res.status(500).json({ success: false, message: 'Server error fetching auto-lyrics' });
    }
};

export const getMissingLyrics = async (req, res) => {
    try {
        const rows = await db
            .select({
                songId: songs.id,
                title: songs.title,
                titleNative: songs.titleNative,
                songType: songs.songType,
                animeTitle: animes.title,
                artistName: artists.name,
                status: songLyrics.status,
                fetchAttempts: songLyrics.fetchAttempts,
            })
            .from(songLyrics)
            .innerJoin(songs, eq(songLyrics.songId, songs.id))
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .leftJoin(artists, eq(songs.artistId, artists.id))
            .where(eq(songLyrics.status, 'not_found'))
            .orderBy(asc(songs.id));

        res.json({ success: true, count: rows.length, songs: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching missing lyrics queue');
        res.status(500).json({ success: false, message: 'Server error fetching missing lyrics' });
    }
};


async function resolveSongFilePath(dbFilePath) {
    const clean = (dbFilePath || '').replace(/^\/+/, '');
    const candidates = [
        path.resolve(process.cwd(), clean),
        path.resolve(process.cwd(), 'public', clean),
    ];
    for (const candidate of candidates) {
        try {
            await fs.access(candidate);
            return candidate;
        } catch {}
    }
    return null;
}

export const trimSongAudio = async (req, res) => {
    const songId = parseInt(req.params.id, 10);
    const start = Number(req.body.start);
    const end = Number(req.body.end);
    const fadeIn = Boolean(req.body.fadeIn);
    const fadeOut = Boolean(req.body.fadeOut);
    const shiftLyrics = Boolean(req.body.shiftLyrics);

    if (!Number.isInteger(songId)) {
        return res.status(400).json({ success: false, message: 'Invalid song ID' });
    }

    try {
        const [song] = await db.select().from(songs).where(eq(songs.id, songId)).limit(1);
        if (!song) {
            return res.status(404).json({ success: false, message: 'Song not found' });
        }

        const diskPath = await resolveSongFilePath(song.filePath);
        if (!diskPath) {
            return res.status(404).json({ success: false, message: 'Audio file not found on server' });
        }

        const { durationSeconds } = await trimAudioFile({
            filePath: diskPath,
            start,
            end,
            fadeIn,
            fadeOut,
        });

        await db
            .update(songs)
            .set({
                durationSeconds,
                ...(shiftLyrics && start > 0 && song.lyrics
                    ? { lyrics: shiftLrcTimestamps(song.lyrics, -start) }
                    : {}),
            })
            .where(eq(songs.id, songId));

        if (shiftLyrics && start > 0) {
            const [lyricsRow] = await db
                .select()
                .from(songLyrics)
                .where(eq(songLyrics.songId, songId))
                .limit(1);

            if (lyricsRow) {
                await db
                    .update(songLyrics)
                    .set({
                        ja: shiftLrcTimestamps(lyricsRow.ja, -start),
                        romaji: shiftLrcTimestamps(lyricsRow.romaji, -start),
                        en: shiftLrcTimestamps(lyricsRow.en, -start),
                    })
                    .where(eq(songLyrics.songId, songId));
            }
        }

        return res.status(200).json({
            success: true,
            duration_seconds: durationSeconds,
            message: 'Audio trimmed successfully',
        });
    } catch (err) {
        console.error('Trim audio error:', err);
        return res.status(500).json({ success: false, message: err.message || 'Failed to trim audio' });
    }
};