import { eq, asc } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { artists, animes } from '../../models/schema.js';
import { logger } from '../../utils/logger.js';

export const getAllArtists = async (req, res) => {
    try {
        const rows = await db
            .select({ id: artists.id, name: artists.name })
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
            .select({ id: animes.id, name: animes.title })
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
        await db.delete(artists).where(eq(artists.id, artistId));
        logger.info({ artistId, adminId: req.user?.id }, 'Artist deleted');
        res.status(200).json({ success: true, message: 'Artist deleted successfully' });
    } catch (err) {
        if (err.code === '23503' || err.cause?.code === '23503') {
            return res.status(400).json({ success: false, message: 'Cannot delete: This artist still has songs linked to them.' });
        }
        logger.error({ err, artistId }, 'Error deleting artist');
        res.status(500).json({ success: false, message: 'Server error deleting artist' });
    }
};

export const deleteAnime = async (req, res) => {
    const animeId = Number(req.params.id);
    try {
        await db.delete(animes).where(eq(animes.id, animeId));
        logger.info({ animeId, adminId: req.user?.id }, 'Anime deleted');
        res.status(200).json({ success: true, message: 'Anime deleted successfully' });
    } catch (err) {
        if (err.code === '23503' || err.cause?.code === '23503') {
            return res.status(400).json({ success: false, message: 'Cannot delete: This anime still has songs linked to it.' });
        }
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
        logger.error({ err, animeId }, 'Error updating anime');
        res.status(500).json({ success: false, message: 'Server error updating anime' });
    }
};