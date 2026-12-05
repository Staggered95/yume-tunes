import { eq, and, asc, desc, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { playlists, playlistSongs, songs, artists } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const playlistSelect = {
    id: playlists.id,
    user_id: playlists.userId,
    name: playlists.name,
    description: playlists.description,
    created_at: playlists.createdAt,
};

const autoCoversSql = sql`(
    SELECT json_agg(s.cover_path)
    FROM (
        SELECT songs.cover_path
        FROM playlist_songs ps
        JOIN songs ON ps.song_id = songs.id
        WHERE ps.playlist_id = ${playlists.id}
        ORDER BY ps.added_at ASC
        LIMIT 4
    ) s
)`;

const createPlaylist = async (req, res) => {
    const userId = req.user.id;
    const { name, description } = req.body;

    try {
        const [playlist] = await db
            .insert(playlists)
            .values({ userId, name, description })
            .returning(playlistSelect);

        logger.info({ playlistId: playlist.id, userId }, 'Playlist created');
        res.status(201).json({ success: true, data: playlist });
    } catch (err) {
        logger.error({ err, userId }, 'Error creating playlist');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

const getPlaylists = async (req, res) => {
    const userId = req.user.id;

    try {
        const rows = await db
            .select({
                ...playlistSelect,
                auto_covers: autoCoversSql,
                song_count: sql`(
                    SELECT COUNT(*)::int
                    FROM playlist_songs
                    WHERE playlist_id = ${playlists.id}
                )`,
            })
            .from(playlists)
            .where(eq(playlists.userId, userId))
            .orderBy(desc(playlists.createdAt));

        const formattedPlaylists = rows.map((playlist) => ({
            ...playlist,
            auto_covers: playlist.auto_covers || [],
        }));

        res.status(200).json({ success: true, data: formattedPlaylists });
    } catch (err) {
        logger.error({ err, userId }, 'Error fetching playlists');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

const getPlaylistById = async (req, res) => {
    const playlistId = Number(req.params.id);
    const userId = req.user.id;

    try {
        const [playlistMeta] = await db
            .select({
                ...playlistSelect,
                auto_covers: autoCoversSql,
            })
            .from(playlists)
            .where(and(eq(playlists.id, playlistId), eq(playlists.userId, userId)))
            .limit(1);

        if (!playlistMeta) {
            return res.status(404).json({ success: false, error: 'Playlist not found or not authorized' });
        }

        playlistMeta.auto_covers = playlistMeta.auto_covers || [];

        const songRows = await db
            .select({
                id: songs.id,
                title: songs.title,
                artist_id: songs.artistId,
                anime_id: songs.animeId,
                file_path: songs.filePath,
                cover_path: songs.coverPath,
                lyrics: songs.lyrics,
                song_type: songs.songType,
                duration_seconds: songs.durationSeconds,
                position_order: playlistSongs.positionOrder,
                added_at: playlistSongs.addedAt,
                artist: artists.name,
            })
            .from(songs)
            .innerJoin(playlistSongs, eq(songs.id, playlistSongs.songId))
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .where(eq(playlistSongs.playlistId, playlistId))
            .orderBy(asc(playlistSongs.addedAt));

        res.status(200).json({
            success: true,
            data: {
                playlist: playlistMeta,
                songs: songRows,
            },
        });
    } catch (err) {
        logger.error({ err, playlistId, userId }, 'Error fetching full playlist details');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

const addToPlaylist = async (req, res) => {
    const playlistId = Number(req.params.playlistId);
    const songId = Number(req.body.songID);
    const { positionOrder } = req.body;
    const userId = req.user.id;

    try {
        const [owned] = await db
            .select({ id: playlists.id })
            .from(playlists)
            .where(and(eq(playlists.id, playlistId), eq(playlists.userId, userId)))
            .limit(1);

        if (!owned) {
            return res.status(403).json({ success: false, error: 'Not authorized to modify this playlist' });
        }

        const [duplicate] = await db
            .select({ songId: playlistSongs.songId })
            .from(playlistSongs)
            .where(and(eq(playlistSongs.playlistId, playlistId), eq(playlistSongs.songId, songId)))
            .limit(1);

        if (duplicate) {
            return res.status(400).json({ success: false, error: 'Song already in playlist' });
        }

        const [inserted] = await db
            .insert(playlistSongs)
            .values({ playlistId, songId, positionOrder })
            .returning({
                playlist_id: playlistSongs.playlistId,
                song_id: playlistSongs.songId,
                position_order: playlistSongs.positionOrder,
                added_at: playlistSongs.addedAt,
            });

        res.status(201).json({ success: true, data: inserted });
    } catch (err) {
        logger.error({ err, playlistId, songId, userId }, 'Error inserting into playlist');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

const deleteFromPlaylist = async (req, res) => {
    const playlistId = Number(req.params.playlistId);
    const songId = Number(req.params.songId);
    const userId = req.user.id;

    try {
        const [owned] = await db
            .select({ id: playlists.id })
            .from(playlists)
            .where(and(eq(playlists.id, playlistId), eq(playlists.userId, userId)))
            .limit(1);

        if (!owned) {
            return res.status(403).json({ success: false, error: 'Not authorized' });
        }

        await db
            .delete(playlistSongs)
            .where(and(eq(playlistSongs.playlistId, playlistId), eq(playlistSongs.songId, songId)));

        res.status(200).json({ success: true, message: 'Song removed' });
    } catch (err) {
        logger.error({ err, playlistId, songId, userId }, 'Error deleting from playlist');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

const deletePlaylist = async (req, res) => {
    const playlistId = Number(req.params.id);
    const userId = req.user.id;

    try {
        const [deleted] = await db
            .delete(playlists)
            .where(and(eq(playlists.id, playlistId), eq(playlists.userId, userId)))
            .returning({ id: playlists.id });

        if (!deleted) {
            return res.status(404).json({ success: false, error: 'Playlist not found or not authorized' });
        }

        logger.info({ playlistId, userId }, 'Playlist deleted');
        res.status(200).json({ success: true, message: 'Playlist deleted completely' });
    } catch (err) {
        logger.error({ err, playlistId, userId }, 'Error deleting playlist');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

const updatePlaylist = async (req, res) => {
    const playlistId = Number(req.params.id);
    const userId = req.user.id;
    const { name, description } = req.body;

    if (!name || !name.trim()) {
        return res.status(400).json({ success: false, error: 'Playlist name is required' });
    }

    const updates = {
        name: name.trim(),
        ...(description !== undefined && { description: description.trim() }),
    };

    try {
        const [updated] = await db
            .update(playlists)
            .set(updates)
            .where(and(eq(playlists.id, playlistId), eq(playlists.userId, userId)))
            .returning(playlistSelect);

        if (!updated) {
            return res.status(404).json({ success: false, error: 'Playlist not found or not authorized' });
        }

        res.status(200).json({ success: true, data: updated });
    } catch (err) {
        logger.error({ err, playlistId, userId }, 'Error updating playlist');
        res.status(500).json({ success: false, error: 'Server error' });
    }
};

export default {
    createPlaylist,
    getPlaylists,
    getPlaylistById,
    addToPlaylist,
    deleteFromPlaylist,
    deletePlaylist,
    updatePlaylist,
};