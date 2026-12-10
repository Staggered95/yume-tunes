import { eq, desc } from 'drizzle-orm';
import { v2 as cloudinary } from 'cloudinary';
import { db } from '../../config/db.js';
import { songs, artists, animes, genres, songGenres } from '../../models/schema.js';
import { deleteMedia } from '../../utils/mediaManager.js';
import { logger } from '../../utils/logger.js';

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

async function uploadCoverToCloudinary(file, optimize = false) {
    const folder = process.env.NODE_ENV === 'production' ? 'covers' : 'dev_covers';
    const options = {
        folder,
        public_id: file.originalname.split('.')[0].replace(/\s+/g, '_'),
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

export const getAllSongs = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: songs.id,
                title: songs.title,
                file_path: songs.filePath,
                cover_path: songs.coverPath,
                song_type: songs.songType,
                lyrics: songs.lyrics,
                artist: artists.name,
                anime: animes.title,
            })
            .from(songs)
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .orderBy(desc(songs.id));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching all songs');
        res.status(500).json({ success: false, message: 'Server error fetching songs' });
    }
};

export const addSong = async (req, res) => {
    const { title, artist_name, anime_title, song_type, duration_seconds, genre } = req.body;

    try {
        const audioPath = `/audio/${req.files['audio_file'][0].filename}`;
        let coverPath = null;

        if (req.files?.['cover_image']) {
            coverPath = await uploadCoverToCloudinary(req.files['cover_image'][0], true);
        }

        const newSongId = await db.transaction(async (tx) => {
            const [artist] = await tx
                .insert(artists)
                .values({ name: artist_name })
                .onConflictDoUpdate({ target: artists.name, set: { name: artist_name } })
                .returning({ id: artists.id });

            let animeId = null;
            if (anime_title?.trim()) {
                const [anime] = await tx
                    .insert(animes)
                    .values({ title: anime_title, artistId: artist.id })
                    .onConflictDoUpdate({ target: animes.title, set: { title: anime_title } })
                    .returning({ id: animes.id });
                animeId = anime.id;
            }

            const [song] = await tx
                .insert(songs)
                .values({
                    title,
                    artistId: artist.id,
                    animeId,
                    filePath: audioPath,
                    coverPath,
                    songType: song_type,
                    durationSeconds: duration_seconds ? Number(duration_seconds) : null,
                })
                .returning({ id: songs.id });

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
    const { title, artist_name, anime_title, song_type, duration_seconds, genre } = req.body;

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
            const [artist] = await tx
                .insert(artists)
                .values({ name: artist_name })
                .onConflictDoUpdate({ target: artists.name, set: { name: artist_name } })
                .returning({ id: artists.id });

            let animeId = null;
            if (anime_title?.trim()) {
                const [anime] = await tx
                    .insert(animes)
                    .values({ title: anime_title, artistId: artist.id })
                    .onConflictDoUpdate({ target: animes.title, set: { title: anime_title } })
                    .returning({ id: animes.id });
                animeId = anime.id;
            }

            await tx
                .update(songs)
                .set({
                    title,
                    artistId: artist.id,
                    animeId,
                    filePath: audioPath,
                    coverPath,
                    songType: song_type,
                    durationSeconds: duration_seconds ? Number(duration_seconds) : null,
                })
                .where(eq(songs.id, songId));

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
        await Promise.all([deleteMedia(currentSong.filePath), deleteMedia(currentSong.coverPath)]);

        logger.info({ songId, adminId: req.user?.id }, 'Song deleted');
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