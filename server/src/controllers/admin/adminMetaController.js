import { eq, asc, sql } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { artists, animes, songs } from '../../models/schema.js';
import { deleteMedia } from '../../utils/mediaManager.js';
import { logger } from '../../utils/logger.js';

async function deleteCoverIfUnused(coverPath) {
    if (!coverPath) return;
    const [[otherSong], [otherAnime], [otherArtist]] = await Promise.all([
        db.select({ id: songs.id }).from(songs).where(eq(songs.coverPath, coverPath)).limit(1),
        db.select({ id: animes.id }).from(animes).where(eq(animes.coverPath, coverPath)).limit(1),
        db.select({ id: artists.id }).from(artists).where(eq(artists.coverPath, coverPath)).limit(1),
    ]);
    if (!otherSong && !otherAnime && !otherArtist) {
        await deleteMedia(coverPath);
    }
}

export const getAllArtists = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: artists.id,
                name: artists.name,
                song_count: sql`(
                    SELECT COUNT(DISTINCT s.id)::int
                    FROM songs s
                    LEFT JOIN song_artists sa ON sa.song_id = s.id
                    WHERE s.artist_id = artists.id OR sa.artist_id = artists.id
                )`,
                primary_song_count: sql`(
                    SELECT COUNT(*)::int
                    FROM songs s
                    WHERE s.artist_id = artists.id
                )`,
            })
            .from(artists)
            .orderBy(asc(artists.name));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching artists');
        res.status(500).json({ success: false, message: 'Server error fetching artists' });
    }
};

export const getAllAnimes = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: animes.id,
                name: animes.title,
                song_count: sql`(
                    SELECT COUNT(*)::int
                    FROM songs s
                    WHERE s.anime_id = animes.id
                )`,
            })
            .from(animes)
            .orderBy(asc(animes.title));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching animes');
        res.status(500).json({ success: false, message: 'Server error fetching animes' });
    }
};

export const deleteArtist = async (req, res) => {
    const artistId = Number(req.params.id);
    try {
        const [[artist], affectedSongs] = await Promise.all([
            db.select({ coverPath: artists.coverPath }).from(artists).where(eq(artists.id, artistId)),
            db.select({ filePath: songs.filePath, coverPath: songs.coverPath })
                .from(songs)
                .where(eq(songs.artistId, artistId)),
        ]);

        if (!artist) {
            return res.status(404).json({ success: false, message: 'Artist not found' });
        }

        await db.delete(artists).where(eq(artists.id, artistId));

        const uniqueCovers = new Set(
            [artist.coverPath, ...affectedSongs.map((s) => s.coverPath)].filter(Boolean)
        );

        await Promise.all([
            ...affectedSongs.map((s) => deleteMedia(s.filePath)),
            ...[...uniqueCovers].map((c) => deleteCoverIfUnused(c)),
        ]);

        logger.info({ artistId, deletedSongs: affectedSongs.length, adminId: req.user?.id }, 'Artist deleted');
        res.status(200).json({
            success: true,
            message: `Artist deleted (${affectedSongs.length} linked song(s) removed)`,
        });
    } catch (err) {
        logger.error({ err, artistId }, 'Error deleting artist');
        res.status(500).json({ success: false, message: 'Server error deleting artist' });
    }
};

export const deleteAnime = async (req, res) => {
    const animeId = Number(req.params.id);
    try {
        const [[anime], affectedSongs] = await Promise.all([
            db.select({ coverPath: animes.coverPath }).from(animes).where(eq(animes.id, animeId)),
            db.select({ filePath: songs.filePath, coverPath: songs.coverPath })
                .from(songs)
                .where(eq(songs.animeId, animeId)),
        ]);

        if (!anime) {
            return res.status(404).json({ success: false, message: 'Anime not found' });
        }

        await db.delete(animes).where(eq(animes.id, animeId));

        const uniqueCovers = new Set(
            [anime.coverPath, ...affectedSongs.map((s) => s.coverPath)].filter(Boolean)
        );

        await Promise.all([
            ...affectedSongs.map((s) => deleteMedia(s.filePath)),
            ...[...uniqueCovers].map((c) => deleteCoverIfUnused(c)),
        ]);

        logger.info({ animeId, deletedSongs: affectedSongs.length, adminId: req.user?.id }, 'Anime deleted');
        res.status(200).json({
            success: true,
            message: `Anime deleted (${affectedSongs.length} linked song(s) removed)`,
        });
    } catch (err) {
        logger.error({ err, animeId }, 'Error deleting anime');
        res.status(500).json({ success: false, message: 'Server error deleting anime' });
    }
};

export const updateArtist = async (req, res) => {
    const artistId = Number(req.params.id);
    const { name } = req.body;
    try {
        await db.update(artists).set({ name }).where(eq(artists.id, artistId));
        res.status(200).json({ success: true, message: 'Artist updated successfully' });
    } catch (err) {
        if (err.code === '23505' || err.cause?.code === '23505') {
            return res.status(409).json({ success: false, message: 'An artist with that name already exists.' });
        }
        logger.error({ err, artistId }, 'Error updating artist');
        res.status(500).json({ success: false, message: 'Server error updating artist' });
    }
};

export const updateAnime = async (req, res) => {
    const animeId = Number(req.params.id);
    const { name } = req.body;
    try {
        await db.update(animes).set({ title: name }).where(eq(animes.id, animeId));
        res.status(200).json({ success: true, message: 'Anime updated successfully' });
    } catch (err) {
        if (err.code === '23505' || err.cause?.code === '23505') {
            return res.status(409).json({ success: false, message: 'An anime with that title already exists.' });
        }
        logger.error({ err, animeId }, 'Error updating anime');
        res.status(500).json({ success: false, message: 'Server error updating anime' });
    }
};