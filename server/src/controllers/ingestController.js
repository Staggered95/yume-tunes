import fs from 'fs/promises';
import { and, eq, or, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { v2 as cloudinary } from 'cloudinary';
import {
    animes,
    artists,
    songs,
    songArtists,
    songLyrics,
} from '../models/schema.js';
import { logger } from '../utils/logger.js';

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

async function safeUnlink(filePath) {
    if (!filePath) return;
    try {
        await fs.unlink(filePath);
    } catch (err) {
        if (err.code !== 'ENOENT') {
            logger.warn({ err, filePath }, 'Failed to clean up audio file');
        }
    }
}

async function uploadRemoteCoverToCloudinary(imageUrl, subfolder, publicIdKey) {
    if (!imageUrl) return null;
    const rootFolder = process.env.NODE_ENV === 'production' ? 'covers' : 'dev_covers';

    try {
        const result = await cloudinary.uploader.upload(imageUrl, {
            folder: `${rootFolder}/${subfolder}`,
            public_id: String(publicIdKey),
            overwrite: false,
            format: 'webp',
            transformation: [
                { width: 800, height: 800, crop: 'limit' },
                { quality: 'auto' },
            ],
        });
        return result.secure_url;
    } catch (err) {
        logger.warn({ err, imageUrl, subfolder, publicIdKey }, 'Cloudinary remote cover upload failed');
        return null;
    }
}

async function findExistingAnime(executor, animeMeta) {
    if (!animeMeta) return null;

    if (animeMeta.animethemesId) {
        const [byId] = await executor
            .select()
            .from(animes)
            .where(eq(animes.animethemesId, animeMeta.animethemesId))
            .limit(1);
        if (byId) return byId;
    }

    const titleChecks = [];
    if (animeMeta.title?.trim()) {
        titleChecks.push(sql`LOWER(${animes.title}) = LOWER(${animeMeta.title.trim()})`);
    }
    if (animeMeta.titleEnglish?.trim()) {
        titleChecks.push(sql`LOWER(${animes.title}) = LOWER(${animeMeta.titleEnglish.trim()})`);
    }
    if (titleChecks.length === 0) return null;

    const [byTitle] = await executor
        .select()
        .from(animes)
        .where(titleChecks.length === 1 ? titleChecks[0] : or(...titleChecks))
        .limit(1);

    return byTitle || null;
}

async function findExistingArtist(executor, artistMeta) {
    if (artistMeta.animethemesId) {
        const [byId] = await executor
            .select()
            .from(artists)
            .where(eq(artists.animethemesId, artistMeta.animethemesId))
            .limit(1);
        if (byId) return byId;
    }

    if (!artistMeta.name?.trim()) return null;

    const [byName] = await executor
        .select()
        .from(artists)
        .where(sql`LOWER(${artists.name}) = LOWER(${artistMeta.name.trim()})`)
        .limit(1);

    return byName || null;
}

async function songAlreadyExists(executor, animeId, songMeta) {
    if (!animeId) return null;

    if (songMeta.animethemesId) {
        const [byId] = await executor
            .select({ id: songs.id })
            .from(songs)
            .where(
                and(
                    eq(songs.animeId, animeId),
                    eq(songs.animethemesId, songMeta.animethemesId)
                )
            )
            .limit(1);
        if (byId) return byId;
    }

    if (songMeta.title?.trim()) {
        const [byTitle] = await executor
            .select({ id: songs.id })
            .from(songs)
            .where(
                and(
                    eq(songs.animeId, animeId),
                    sql`LOWER(${songs.title}) = LOWER(${songMeta.title.trim()})`
                )
            )
            .limit(1);
        if (byTitle) return byTitle;
    }

    return null;
}

/**
 * POST /ingest/check
 * Body: { items: [{ key, animeAnimethemesId, animeTitle, animeTitleEnglish, songAnimethemesId, songTitle }] }
 * Returns which keys already exist in Postgres so the CLI skips downloading them.
 */
export const checkExisting = async (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, message: 'items must be an array' });
    }

    try {
        const existingKeys = [];
        const animeCache = new Map();

        for (const item of items) {
            const cacheKey = item.animeAnimethemesId || item.animeTitle?.toLowerCase();
            let existingAnime;

            if (animeCache.has(cacheKey)) {
                existingAnime = animeCache.get(cacheKey);
            } else {
                existingAnime = await findExistingAnime(db, {
                    animethemesId: item.animeAnimethemesId,
                    title: item.animeTitle,
                    titleEnglish: item.animeTitleEnglish,
                });
                animeCache.set(cacheKey, existingAnime);
            }

            if (!existingAnime) continue;

            const match = await songAlreadyExists(db, existingAnime.id, {
                animethemesId: item.songAnimethemesId,
                title: item.songTitle,
            });

            if (match) {
                existingKeys.push(item.key);
            }
        }

        res.json({
            success: true,
            existingKeys,
            stats: {
                total: items.length,
                existing: existingKeys.length,
                missing: items.length - existingKeys.length,
            },
        });
    } catch (err) {
        logger.error({ err }, 'Error checking existing ingest items');
        res.status(500).json({ success: false, message: 'Server error checking items' });
    }
};

/**
 * POST /ingest/song
 * Multipart form-data:
 *   - audio_file: normalized 128k .m4a file
 *   - metadata: JSON string { anime, song, artists, lyrics }
 */
export const ingestSong = async (req, res) => {
    const uploadedFile = req.file;
    if (!uploadedFile) {
        return res.status(400).json({ success: false, message: 'audio_file is required' });
    }

    let metadata;
    try {
        metadata = typeof req.body.metadata === 'string'
            ? JSON.parse(req.body.metadata)
            : req.body.metadata;
    } catch {
        await safeUnlink(uploadedFile.path);
        return res.status(400).json({ success: false, message: 'Invalid JSON in metadata field' });
    }

    const { anime: animeMeta, song: songMeta, artists: rawArtists = [], lyrics: lyricsMeta } = metadata || {};

    if (!animeMeta?.title || !songMeta?.title) {
        await safeUnlink(uploadedFile.path);
        return res.status(400).json({
            success: false,
            message: 'metadata.anime.title and metadata.song.title are required',
        });
    }

    // Deduplicate artists (AnimeThemes can emit multiple performance rows for band members)
    const dedupedArtists = [];
    const seenArtists = new Set();
    for (const a of rawArtists) {
        if (!a?.name?.trim()) continue;
        const dedupKey = a.animethemesId ? `id:${a.animethemesId}` : `name:${a.name.trim().toLowerCase()}`;
        if (seenArtists.has(dedupKey)) continue;
        seenArtists.add(dedupKey);
        dedupedArtists.push({
            animethemesId: a.animethemesId ?? null,
            name: a.name.trim(),
            nameNative: a.nameNative?.trim() || null,
            coverUrl: a.coverUrl || null,
            asCharacter: a.asCharacter?.trim() || null,
        });
    }

    try {
        // 1. Pre-check duplicate song BEFORE calling Cloudinary
        const existingAnimePre = await findExistingAnime(db, animeMeta);
        if (existingAnimePre) {
            const existingSong = await songAlreadyExists(db, existingAnimePre.id, songMeta);
            if (existingSong) {
                await safeUnlink(uploadedFile.path);
                return res.status(200).json({
                    success: true,
                    skipped: true,
                    songId: existingSong.id,
                    message: 'Song already exists',
                });
            }
        }

        // 2. Upload covers to Cloudinary ONLY when DB doesn't already have one
        let animeCoverUrl = existingAnimePre?.coverPath || null;
        if (!animeCoverUrl && animeMeta.coverUrl) {
            const key = animeMeta.animethemesId ? `anime_${animeMeta.animethemesId}` : `anime_${Date.now()}`;
            animeCoverUrl = await uploadRemoteCoverToCloudinary(animeMeta.coverUrl, 'animes', key);
        }

        const resolvedArtistCovers = new Map();
        for (const a of dedupedArtists) {
            const existingArtistPre = await findExistingArtist(db, a);
            if (existingArtistPre?.coverPath) {
                resolvedArtistCovers.set(a.name.toLowerCase(), existingArtistPre.coverPath);
            } else if (a.coverUrl) {
                const key = a.animethemesId ? `artist_${a.animethemesId}` : `artist_${Date.now()}`;
                const uploaded = await uploadRemoteCoverToCloudinary(a.coverUrl, 'artists', key);
                resolvedArtistCovers.set(a.name.toLowerCase(), uploaded);
            }
        }

        const audioPath = `/audio/${uploadedFile.filename}`;
        const themeType = songMeta.themeType ? songMeta.themeType.toUpperCase() : null;
        const themeSequence = songMeta.themeSequence != null ? Number(songMeta.themeSequence) : null;
        const legacySongType = songMeta.songType
            || (themeType ? `${themeType}${themeSequence || ''}` : null);

        // 3. Atomic DB insert/upsert
        const result = await db.transaction(async (tx) => {
            // Upsert anime
            let animeRow = await findExistingAnime(tx, animeMeta);
            if (animeRow) {
                const updates = {};
                if (!animeRow.animethemesId && animeMeta.animethemesId) updates.animethemesId = animeMeta.animethemesId;
                if (!animeRow.titleEnglish && animeMeta.titleEnglish) updates.titleEnglish = animeMeta.titleEnglish;
                if (!animeRow.releaseYear && animeMeta.releaseYear) updates.releaseYear = Number(animeMeta.releaseYear);
                if (!animeRow.format && animeMeta.format) updates.format = animeMeta.format;
                if (!animeRow.seriesSlug && animeMeta.seriesSlug) updates.seriesSlug = animeMeta.seriesSlug;
                if (!animeRow.coverPath && animeCoverUrl) updates.coverPath = animeCoverUrl;

                if (Object.keys(updates).length > 0) {
                    const [updated] = await tx
                        .update(animes)
                        .set(updates)
                        .where(eq(animes.id, animeRow.id))
                        .returning();
                    animeRow = updated;
                }
            } else {
                const [inserted] = await tx
                    .insert(animes)
                    .values({
                        title: animeMeta.title.trim(),
                        titleEnglish: animeMeta.titleEnglish?.trim() || null,
                        artistId: null,
                        releaseYear: animeMeta.releaseYear ? Number(animeMeta.releaseYear) : null,
                        format: animeMeta.format || null,
                        seriesSlug: animeMeta.seriesSlug || null,
                        coverPath: animeCoverUrl,
                        animethemesId: animeMeta.animethemesId ?? null,
                    })
                    .returning();
                animeRow = inserted;
            }

            // Upsert artists
            const artistRows = [];
            for (const a of dedupedArtists) {
                const coverPath = resolvedArtistCovers.get(a.name.toLowerCase()) || null;
                let artistRow = await findExistingArtist(tx, a);

                if (artistRow) {
                    const updates = {};
                    if (!artistRow.animethemesId && a.animethemesId) updates.animethemesId = a.animethemesId;
                    if (!artistRow.nameNative && a.nameNative) updates.nameNative = a.nameNative;
                    if (!artistRow.coverPath && coverPath) updates.coverPath = coverPath;

                    if (Object.keys(updates).length > 0) {
                        const [updated] = await tx
                            .update(artists)
                            .set(updates)
                            .where(eq(artists.id, artistRow.id))
                            .returning();
                        artistRow = updated;
                    }
                } else {
                    const [inserted] = await tx
                        .insert(artists)
                        .values({
                            name: a.name,
                            nameNative: a.nameNative,
                            coverPath,
                            animethemesId: a.animethemesId,
                        })
                        .returning();
                    artistRow = inserted;
                }

                artistRows.push({ row: artistRow, asCharacter: a.asCharacter });
            }

            const primaryArtistId = artistRows[0]?.row.id ?? null;

            // Insert song
            const [insertedSong] = await tx
                .insert(songs)
                .values({
                    title: songMeta.title.trim(),
                    titleNative: songMeta.titleNative?.trim() || null,
                    artistId: primaryArtistId,
                    animeId: animeRow.id,
                    durationSeconds: songMeta.durationSeconds ? Math.round(Number(songMeta.durationSeconds)) : null,
                    filePath: audioPath,
                    coverPath: animeRow.coverPath || animeCoverUrl,
                    songType: legacySongType,
                    themeType,
                    themeSequence,
                    season: 1,
                    animethemesId: songMeta.animethemesId ?? null,
                    sourceUrl: songMeta.sourceUrl || null,
                })
                .returning({ id: songs.id });

            // Link all artists in song_artists
            if (artistRows.length > 0) {
                await tx.insert(songArtists).values(
                    artistRows.map((entry, idx) => ({
                        songId: insertedSong.id,
                        artistId: entry.row.id,
                        asCharacter: entry.asCharacter,
                        displayOrder: idx + 1,
                    }))
                );
            }

            // Seed song_lyrics queue row for the 2:00 AM lyrics cron
            const hasJa = Boolean(lyricsMeta?.ja?.trim());
            await tx.insert(songLyrics).values({
                songId: insertedSong.id,
                ja: hasJa ? lyricsMeta.ja.trim() : null,
                status: hasJa ? 'fetched_ja' : 'pending_fetch',
                fetchAttempts: lyricsMeta?.lrclibAttempted ? 1 : 0,
            });

            return {
                songId: insertedSong.id,
                animeId: animeRow.id,
                artistIds: artistRows.map((e) => e.row.id),
                filePath: audioPath,
            };
        });

        logger.info(
            { ...result, title: songMeta.title, anime: animeMeta.title },
            'Ingested song successfully'
        );
        res.status(201).json({ success: true, skipped: false, ...result });
    } catch (err) {
        await safeUnlink(uploadedFile.path);
        logger.error({ err, title: songMeta?.title }, 'Error ingesting song');
        res.status(500).json({ success: false, message: 'Server error ingesting song' });
    }
};