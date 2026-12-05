import { eq, and, desc } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { likedSongs, songs, animes, artists } from '../../models/schema.js';
import { logger } from '../../utils/logger.js';

export const toggleLikeSong = async (req, res) => {
    const userId = req.user.id;
    const songId = Number(req.params.id);

    try {
        const [existing] = await db
            .select({ songId: likedSongs.songId })
            .from(likedSongs)
            .where(and(eq(likedSongs.userId, userId), eq(likedSongs.songId, songId)))
            .limit(1);

        if (existing) {
            await db
                .delete(likedSongs)
                .where(and(eq(likedSongs.userId, userId), eq(likedSongs.songId, songId)));
            return res.status(201).json({ success: true, message: 'liked' });
        }

        await db.insert(likedSongs).values({ userId, songId });
        res.status(201).json({ success: true, message: 'disliked' });
    } catch (err) {
        logger.error({ err, userId, songId }, 'Error toggling liked song');
        res.status(500).json({ success: false, error: err.message });
    }
};

export const getLikedSongs = async (req, res) => {
    const userId = req.user.id;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;

    try {
        const rows = await db
            .select({
                id: songs.id,
                title: songs.title,
                song_type: songs.songType,
                duration_seconds: songs.durationSeconds,
                file_path: songs.filePath,
                cover_path: songs.coverPath,
                anime: animes.title,
                artist: artists.name,
                liked_at: likedSongs.likedAt,
            })
            .from(likedSongs)
            .innerJoin(songs, eq(likedSongs.songId, songs.id))
            .innerJoin(animes, eq(songs.animeId, animes.id))
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .where(eq(likedSongs.userId, userId))
            .orderBy(desc(likedSongs.likedAt))
            .limit(limit)
            .offset(offset);

        res.status(200).json({
            success: true,
            data: rows,
            pagination: {
                currentPage: page,
                limit,
                hasMore: rows.length === limit,
            },
        });
    } catch (err) {
        logger.error({ err, userId, page, limit }, 'Error fetching liked songs');
        res.status(500).json({ success: false, error: err.message });
    }
};

export const getLikedSongsMinimalData = async (req, res) => {
    const userId = req.user.id;

    try {
        const rows = await db
            .select({ id: likedSongs.songId })
            .from(likedSongs)
            .where(eq(likedSongs.userId, userId))
            .orderBy(desc(likedSongs.likedAt));

        res.status(200).json({ success: true, data: rows.map((r) => r.id) });
    } catch (err) {
        logger.error({ err, userId }, 'Error fetching minimal liked songs');
        res.status(500).json({ success: false, error: err.message });
    }
};