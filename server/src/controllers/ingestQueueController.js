import { eq, inArray, desc, asc, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { animes, songs, ingestQueue, users } from '../models/schema.js';
import { searchAnimeThemes, matchTrackCandidates } from '../services/ingestSearchService.js';
import { logger } from '../utils/logger.js';

const norm = (s = '') => s.trim().toLowerCase();

function extractYoutubeThumb(url = '') {
    const m = url.match(/(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/);
    return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
}

// === MODERATOR: Search AnimeThemes + DB/Queue Status ===
export async function searchAnimeForModerator(req, res) {
    const q = String(req.query.q || '').trim();
    if (!q) {
        return res.status(400).json({ success: false, message: 'Query parameter "q" is required' });
    }

    try {
        const results = await searchAnimeThemes(q, 10);
        if (results.length === 0) {
            return res.status(200).json({ success: true, data: [] });
        }

        // Load existing animes + songs + active queue items to compute exact status
        const [dbAnimes, dbSongs, activeQueue] = await Promise.all([
            db.select({
                id: animes.id,
                animethemesId: animes.animethemesId,
                title: animes.title,
                titleEnglish: animes.titleEnglish,
            }).from(animes),
            db.select({
                animeId: songs.animeId,
                animethemesId: songs.animethemesId,
                title: songs.title,
            }).from(songs),
            db.select({
                trackKey: ingestQueue.trackKey,
                status: ingestQueue.status,
            })
                .from(ingestQueue)
                .where(inArray(ingestQueue.status, ['pending', 'approved'])),
        ]);

        const queuedKeys = new Set(activeQueue.map((row) => row.trackKey));

        // Build lookup maps for existing animes & songs
        const animeByAtId = new Map();
        const animeByTitle = new Map();
        for (const a of dbAnimes) {
            if (a.animethemesId) animeByAtId.set(a.animethemesId, a.id);
            if (a.title) animeByTitle.set(norm(a.title), a.id);
            if (a.titleEnglish) animeByTitle.set(norm(a.titleEnglish), a.id);
        }

        const songsByAnimeId = new Map();
        for (const s of dbSongs) {
            if (!songsByAnimeId.has(s.animeId)) {
                songsByAnimeId.set(s.animeId, { atIds: new Set(), titles: new Set() });
            }
            const bucket = songsByAnimeId.get(s.animeId);
            if (s.animethemesId) bucket.atIds.add(s.animethemesId);
            if (s.title) bucket.titles.add(norm(s.title));
        }

        const enriched = results.map((anime) => {
            const matchedAnimeId =
                animeByAtId.get(anime.animethemesId) ??
                animeByTitle.get(norm(anime.title)) ??
                (anime.titleEnglish ? animeByTitle.get(norm(anime.titleEnglish)) : undefined);

            const songBucket = matchedAnimeId ? songsByAnimeId.get(matchedAnimeId) : null;

            let existingCount = 0;
            let queuedCount = 0;

            const tracks = anime.tracks.map((track) => {
                const existsInDb = Boolean(
                    songBucket &&
                    (songBucket.atIds.has(track.song.animethemesId) ||
                        songBucket.titles.has(norm(track.song.title)))
                );

                let dbStatus = 'new';
                if (existsInDb) {
                    dbStatus = 'exists';
                    existingCount++;
                } else if (queuedKeys.has(track.key)) {
                    dbStatus = 'queued';
                    queuedCount++;
                }

                return { ...track, dbStatus };
            });

            const totalCount = tracks.length;
            let status = 'new';
            if (totalCount > 0 && existingCount === totalCount) status = 'complete';
            else if (existingCount > 0 || queuedCount > 0) status = 'partial';

            return {
                ...anime,
                status,
                existingCount,
                queuedCount,
                totalCount,
                tracks,
            };
        });

        res.status(200).json({ success: true, data: enriched });
    } catch (err) {
        logger.error({ err, q }, 'Error in searchAnimeForModerator');
        res.status(500).json({ success: false, message: err.message });
    }
}

// === MODERATOR: Match Single Track (LRCLIB + YouTube Candidates) ===
export async function matchTrackForModerator(req, res) {
    const { song, artists = [], anime = null } = req.body || {};
    if (!song?.title) {
        return res.status(400).json({ success: false, message: 'song.title is required' });
    }

    try {
        const result = await matchTrackCandidates(song, artists, anime);
        res.status(200).json({ success: true, data: result });
    } catch (err) {
        logger.error({ err, title: song.title }, 'Error in matchTrackForModerator');
        res.status(500).json({ success: false, message: err.message });
    }
}

// === MODERATOR: Submit Curated Tracks to Queue ===
export async function submitToQueue(req, res) {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
        return res.status(400).json({ success: false, message: 'items array is required' });
    }

    try {
        const keys = items.map((i) => i.trackKey).filter(Boolean);
        const existingActive = keys.length > 0
            ? await db
                .select({ trackKey: ingestQueue.trackKey })
                .from(ingestQueue)
                .where(inArray(ingestQueue.trackKey, keys))
            : [];

        const activeSet = new Set(existingActive.map((r) => r.trackKey));
        const toInsert = [];

        for (const item of items) {
            if (!item.trackKey || !item.youtubeUrl || !item.anime || !item.song) continue;
            if (activeSet.has(item.trackKey)) continue;
            activeSet.add(item.trackKey);

            toInsert.push({
                submittedBy: req.user?.id || null,
                status: 'pending',
                trackKey: item.trackKey,
                animePayload: item.anime,
                songPayload: item.song,
                artistsPayload: Array.isArray(item.artists) ? item.artists : [],
                youtubeUrl: item.youtubeUrl.trim(),
                youtubeTitle: item.youtubeTitle || null,
                youtubeChannel: item.youtubeChannel || null,
                youtubeThumbnail: item.youtubeThumbnail || extractYoutubeThumb(item.youtubeUrl),
                youtubeDuration: item.youtubeDuration ? Math.round(Number(item.youtubeDuration)) : null,
                matchScore: item.matchScore ?? null,
                lrclibJa: item.lrclibJa || null,
                lrclibAttempted: Boolean(item.lrclibAttempted),
                notes: item.notes || null,
            });
        }

        if (toInsert.length === 0) {
            return res.status(200).json({
                success: true,
                insertedCount: 0,
                message: 'All selected tracks are already in the queue',
                data: [],
            });
        }

        const inserted = await db.insert(ingestQueue).values(toInsert).returning();

        res.status(201).json({
            success: true,
            insertedCount: inserted.length,
            message: `${inserted.length} track(s) submitted — awaiting admin approval`,
            data: inserted,
        });
    } catch (err) {
        logger.error({ err, userId: req.user?.id }, 'Error in submitToQueue');
        res.status(500).json({ success: false, message: err.message });
    }
}

// === ADMIN: List Queue Items ===
export async function listQueue(req, res) {
    const status = String(req.query.status || 'pending').toLowerCase();

    try {
        let query = db
            .select({
                id: ingestQueue.id,
                status: ingestQueue.status,
                trackKey: ingestQueue.trackKey,
                animePayload: ingestQueue.animePayload,
                songPayload: ingestQueue.songPayload,
                artistsPayload: ingestQueue.artistsPayload,
                youtubeUrl: ingestQueue.youtubeUrl,
                youtubeTitle: ingestQueue.youtubeTitle,
                youtubeChannel: ingestQueue.youtubeChannel,
                youtubeThumbnail: ingestQueue.youtubeThumbnail,
                youtubeDuration: ingestQueue.youtubeDuration,
                matchScore: ingestQueue.matchScore,
                lrclibJa: ingestQueue.lrclibJa,
                lrclibAttempted: ingestQueue.lrclibAttempted,
                songId: ingestQueue.songId,
                notes: ingestQueue.notes,
                createdAt: ingestQueue.createdAt,
                updatedAt: ingestQueue.updatedAt,
                submittedByUsername: users.username,
            })
            .from(ingestQueue)
            .leftJoin(users, eq(ingestQueue.submittedBy, users.id));

        if (status !== 'all') {
            query = query.where(eq(ingestQueue.status, status));
        }

        const rows = await query.orderBy(desc(ingestQueue.createdAt));
        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err, status }, 'Error in listQueue');
        res.status(500).json({ success: false, message: err.message });
    }
}

// === ADMIN: Approve / Reject / Edit Queue Item ===
export async function reviewQueueItem(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: 'Invalid queue item id' });
    }

    const { status, youtubeUrl, youtubeTitle, youtubeChannel, youtubeThumbnail, youtubeDuration, notes } =
        req.body || {};

    const allowedStatuses = ['pending', 'approved', 'rejected', 'completed'];
    if (status && !allowedStatuses.includes(status)) {
        return res.status(400).json({ success: false, message: `Invalid status: ${status}` });
    }

    const updates = {
        reviewedBy: req.user?.id || null,
        updatedAt: sql`CURRENT_TIMESTAMP`,
    };
    if (status) updates.status = status;
    if (youtubeUrl) {
        updates.youtubeUrl = youtubeUrl.trim();
        updates.youtubeThumbnail = youtubeThumbnail || extractYoutubeThumb(youtubeUrl);
    }
    if (youtubeTitle !== undefined) updates.youtubeTitle = youtubeTitle;
    if (youtubeChannel !== undefined) updates.youtubeChannel = youtubeChannel;
    if (youtubeDuration !== undefined) updates.youtubeDuration = youtubeDuration;
    if (notes !== undefined) updates.notes = notes;

    try {
        const [updated] = await db
            .update(ingestQueue)
            .set(updates)
            .where(eq(ingestQueue.id, id))
            .returning();

        if (!updated) {
            return res.status(404).json({ success: false, message: 'Queue item not found' });
        }

        res.status(200).json({ success: true, data: updated });
    } catch (err) {
        logger.error({ err, id }, 'Error in reviewQueueItem');
        res.status(500).json({ success: false, message: err.message });
    }
}

// === ADMIN: Delete Queue Item ===
export async function deleteQueueItem(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: 'Invalid queue item id' });
    }

    try {
        const [deleted] = await db
            .delete(ingestQueue)
            .where(eq(ingestQueue.id, id))
            .returning({ id: ingestQueue.id });

        if (!deleted) {
            return res.status(404).json({ success: false, message: 'Queue item not found' });
        }

        res.status(200).json({ success: true, id: deleted.id });
    } catch (err) {
        logger.error({ err, id }, 'Error in deleteQueueItem');
        res.status(500).json({ success: false, message: err.message });
    }
}

// === CLI WORKER: Fetch Approved Queue ===
export async function getApprovedQueueForCli(req, res) {
    try {
        const rows = await db
            .select()
            .from(ingestQueue)
            .where(eq(ingestQueue.status, 'approved'))
            .orderBy(asc(ingestQueue.createdAt));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error in getApprovedQueueForCli');
        res.status(500).json({ success: false, message: err.message });
    }
}

// === CLI WORKER: Mark Queue Item Completed ===
export async function markQueueCompleted(req, res) {
    const id = Number(req.params.id);
    const { songId = null } = req.body || {};
    if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: 'Invalid queue item id' });
    }

    try {
        const [updated] = await db
            .update(ingestQueue)
            .set({
                status: 'completed',
                songId: songId ? Number(songId) : null,
                updatedAt: sql`CURRENT_TIMESTAMP`,
            })
            .where(eq(ingestQueue.id, id))
            .returning();

        if (!updated) {
            return res.status(404).json({ success: false, message: 'Queue item not found' });
        }

        res.status(200).json({ success: true, data: updated });
    } catch (err) {
        logger.error({ err, id }, 'Error in markQueueCompleted');
        res.status(500).json({ success: false, message: err.message });
    }
}