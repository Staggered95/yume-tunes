import { eq, and, desc, sql } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { likedSongs, songs, animes, artists } from '../../models/schema.js';
import { isSlimRequest, getSongQueryConfig } from '../../utils/songSelect.js';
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
    const slim = isSlimRequest(req);
    const maxLimit = slim ? 500 : 100;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const rawLimit = parseInt(req.query.limit, 10) || 20;
    const limit = Math.min(Math.max(1, rawLimit), maxLimit);
    const offset = (page - 1) * limit;
    const { selectFields, withLyricsJoin } = getSongQueryConfig(slim);

    try {
        const rawRows = await withLyricsJoin(
            db
                .select({
                    ...selectFields,
                    liked_at: likedSongs.likedAt,
                    _total_count: sql`COUNT(*) OVER()::int`,
                })
                .from(likedSongs)
                .innerJoin(songs, eq(likedSongs.songId, songs.id))
                .leftJoin(animes, eq(songs.animeId, animes.id))
                .leftJoin(artists, eq(songs.artistId, artists.id))
        )
            .where(eq(likedSongs.userId, userId))
            .orderBy(desc(likedSongs.likedAt))
            .limit(limit)
            .offset(offset);

        const total = rawRows.length > 0 ? Number(rawRows[0]._total_count) : (page === 1 ? 0 : null);
        const data = rawRows.map(({ _total_count, ...song }) => song);
        const hasMore = total !== null ? offset + data.length < total : data.length === limit;

        res.status(200).json({
            success: true,
            data,
            pagination: {
                currentPage: page,
                limit,
                ...(total !== null ? { total } : {}),
                hasMore,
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