import { unlink } from 'fs/promises';
import { eq, and, or, asc, desc, inArray, sql, not } from 'drizzle-orm';
import { db } from '../config/db.js';
import { v2 as cloudinary } from 'cloudinary';
import {
    collections,
    collectionSongs,
    songs,
    animes,
    artists,
} from '../models/schema.js';
import { isSlimRequest, getSongQueryConfig } from '../utils/songSelect.js';
import { logger } from '../utils/logger.js';


cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

const slugify = (text = '') =>
    String(text)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const parseJsonField = (value, fallback) => {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'object') return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

const uploadCoverToCloudinary = async (file) => {
    if (!file) return null;
    if (file.path.includes('cloudinary')) return file.path;

    const folderName =
        process.env.NODE_ENV === 'production' ? 'collection_covers' : 'dev_collection_covers';
    const result = await cloudinary.uploader.upload(file.path, {
        folder: folderName,
        format: 'webp',
        transformation: [{ width: 1920, crop: 'limit' }, { quality: 'auto:best' }],
    });
    await unlink(file.path).catch(() => {});
    return result.secure_url;
};



const getCollections = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: collections.id,
                slug: collections.slug,
                title: collections.title,
                subtitle: collections.subtitle,
                description: collections.description,
                cover_path: collections.coverPath,
                collection_type: collections.collectionType,
                filter_rules: collections.filterRules,
                created_at: collections.createdAt,
            })
            .from(collections)
            .where(eq(collections.isActive, true))
            .orderBy(desc(collections.createdAt));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching collections');
        res.status(500).json({ success: false, error: err.message });
    }
};

const getCollectionBySlug = async (req, res) => {
    const { slug } = req.params;
    const slim = isSlimRequest(req);
    const maxLimit = slim ? 500 : 100;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const rawLimit = parseInt(req.query.limit, 10) || 20;
    const limit = Math.min(Math.max(1, rawLimit), maxLimit);
    const offset = (page - 1) * limit;
    const { selectFields, withLyricsJoin } = getSongQueryConfig(slim);

    try {
        const [collection] = await db
            .select({
                id: collections.id,
                slug: collections.slug,
                title: collections.title,
                subtitle: collections.subtitle,
                description: collections.description,
                cover_path: collections.coverPath,
                collection_type: collections.collectionType,
                filter_rules: collections.filterRules,
            })
            .from(collections)
            .where(and(eq(collections.slug, slug), eq(collections.isActive, true)))
            .limit(1);

        if (!collection) {
            return res.status(404).json({ success: false, error: 'Collection not found' });
        }

        let rawRows = [];

        if (collection.collection_type === 'curated') {
            rawRows = await withLyricsJoin(
                db
                    .select({
                        ...selectFields,
                        position_order: collectionSongs.positionOrder,
                        _total_count: sql`COUNT(*) OVER()::int`,
                    })
                    .from(collectionSongs)
                    .innerJoin(songs, eq(collectionSongs.songId, songs.id))
                    .leftJoin(animes, eq(songs.animeId, animes.id))
                    .leftJoin(artists, eq(songs.artistId, artists.id))
            )
                .where(eq(collectionSongs.collectionId, collection.id))
                .orderBy(asc(collectionSongs.positionOrder), asc(collectionSongs.addedAt))
                .limit(limit)
                .offset(offset);
        } else {
            const rules = collection.filter_rules || {};
            const tags = Array.isArray(rules.tags)
                ? rules.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
                : [];
            const themeTypes = Array.isArray(rules.theme_types)
                ? rules.theme_types.map((t) => String(t).trim().toUpperCase()).filter(Boolean)
                : [];
            const matchMode = rules.match_mode === 'all' ? 'all' : 'any';

            const conditions = [];

            if (tags.length > 0) {
                if (matchMode === 'all') {
                    for (const tag of tags) {
                        conditions.push(
                            sql`EXISTS (
                                SELECT 1 FROM song_tags st
                                JOIN tags t ON t.id = st.tag_id
                                WHERE st.song_id = ${songs.id}
                                  AND LOWER(t.name) = ${tag}
                            )`
                        );
                    }
                } else {
                    const tagList = sql.join(tags.map((t) => sql`${t}`), sql`, `);
                    conditions.push(
                        sql`EXISTS (
                            SELECT 1 FROM song_tags st
                            JOIN tags t ON t.id = st.tag_id
                            WHERE st.song_id = ${songs.id}
                              AND LOWER(t.name) IN (${tagList})
                        )`
                    );
                }
            }

            if (themeTypes.length > 0) {
                conditions.push(
                    or(
                        inArray(songs.themeType, themeTypes),
                        inArray(songs.songType, themeTypes)
                    )
                );
            }

            const orderBy = tags.length > 0
                ? [
                      sql`(
                          SELECT COALESCE(SUM(st.weight), 0)
                          FROM song_tags st
                          JOIN tags t ON t.id = st.tag_id
                          WHERE st.song_id = ${songs.id}
                            AND LOWER(t.name) IN (${sql.join(tags.map((t) => sql`${t}`), sql`, `)})
                      ) DESC`,
                      asc(songs.id),
                  ]
                : [desc(songs.id)];

            const baseQuery = withLyricsJoin(
                db
                    .select({
                        ...selectFields,
                        _total_count: sql`COUNT(*) OVER()::int`,
                    })
                    .from(songs)
                    .leftJoin(animes, eq(songs.animeId, animes.id))
                    .leftJoin(artists, eq(songs.artistId, artists.id))
            );

            rawRows = await (conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery)
                .orderBy(...orderBy)
                .limit(limit)
                .offset(offset);
        }

        const total = rawRows.length > 0 ? Number(rawRows[0]._total_count) : (page === 1 ? 0 : null);
        const songData = rawRows.map(({ _total_count, ...song }) => song);
        const hasMore = total !== null ? offset + songData.length < total : songData.length === limit;

        res.status(200).json({
            success: true,
            collection,
            data: songData,
            pagination: {
                currentPage: page,
                limit,
                ...(total !== null ? { total } : {}),
                hasMore,
            },
        });
    } catch (err) {
        logger.error({ err, slug, page, limit }, 'Error fetching collection by slug');
        res.status(500).json({ success: false, error: err.message });
    }
};


const adminGetCollections = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: collections.id,
                slug: collections.slug,
                title: collections.title,
                subtitle: collections.subtitle,
                description: collections.description,
                cover_path: collections.coverPath,
                collection_type: collections.collectionType,
                filter_rules: collections.filterRules,
                is_active: collections.isActive,
                created_at: collections.createdAt,
                curated_count: sql`(
                    SELECT COUNT(*)::int
                    FROM collection_songs cs
                    WHERE cs.collection_id = ${collections.id}
                )`,
            })
            .from(collections)
            .orderBy(desc(collections.createdAt));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching admin collections');
        res.status(500).json({ success: false, message: 'Error fetching collections' });
    }
};

const adminGetCollectionById = async (req, res) => {
    const collectionId = Number(req.params.id);
    if (!Number.isInteger(collectionId)) {
        return res.status(400).json({ success: false, message: 'Invalid collection ID' });
    }

    try {
        const [collection] = await db
            .select({
                id: collections.id,
                slug: collections.slug,
                title: collections.title,
                subtitle: collections.subtitle,
                description: collections.description,
                cover_path: collections.coverPath,
                collection_type: collections.collectionType,
                filter_rules: collections.filterRules,
                is_active: collections.isActive,
            })
            .from(collections)
            .where(eq(collections.id, collectionId))
            .limit(1);

        if (!collection) {
            return res.status(404).json({ success: false, message: 'Collection not found' });
        }

        const curatedSongs = await db
            .select({
                id: songs.id,
                title: songs.title,
                cover_path: songs.coverPath,
                anime: animes.title,
                artist: sql`COALESCE(${artists.name}, 'Unknown Artist')`,
                position_order: collectionSongs.positionOrder,
            })
            .from(collectionSongs)
            .innerJoin(songs, eq(collectionSongs.songId, songs.id))
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .leftJoin(artists, eq(songs.artistId, artists.id))
            .where(eq(collectionSongs.collectionId, collectionId))
            .orderBy(asc(collectionSongs.positionOrder), asc(collectionSongs.addedAt));

        res.status(200).json({
            success: true,
            data: { ...collection, songs: curatedSongs },
        });
    } catch (err) {
        logger.error({ err, collectionId }, 'Error fetching collection details');
        res.status(500).json({ success: false, message: 'Error fetching collection' });
    }
};

const adminCreateCollection = async (req, res) => {
    const { title, slug, subtitle, description, collection_type, cover_path } = req.body;
    const finalSlug = slugify(slug || title);

    if (!title?.trim() || !finalSlug) {
        return res.status(400).json({ success: false, message: 'Title and valid slug are required' });
    }

    const type = collection_type === 'curated' ? 'curated' : 'dynamic';
    const filterRules = parseJsonField(req.body.filter_rules, {});
    const songIds = parseJsonField(req.body.song_ids, []);

    try {
        let finalCoverPath = cover_path?.trim() || null;
        if (req.file) {
            finalCoverPath = await uploadCoverToCloudinary(req.file);
        }

        const [created] = await db
            .insert(collections)
            .values({
                slug: finalSlug,
                title: title.trim(),
                subtitle: subtitle?.trim() || null,
                description: description?.trim() || null,
                coverPath: finalCoverPath,
                collectionType: type,
                filterRules: type === 'dynamic' ? filterRules : {},
            })
            .returning({ id: collections.id, slug: collections.slug });

        if (type === 'curated' && Array.isArray(songIds) && songIds.length > 0) {
            const rows = songIds
                .map((id, idx) => ({
                    collectionId: created.id,
                    songId: Number(id),
                    positionOrder: idx,
                }))
                .filter((r) => Number.isInteger(r.songId) && r.songId > 0);

            if (rows.length > 0) {
                await db.insert(collectionSongs).values(rows).onConflictDoNothing();
            }
        }

        logger.info({ collectionId: created.id, slug: created.slug, adminId: req.user?.id }, 'Collection created');
        res.status(201).json({ success: true, data: created, message: 'Collection created!' });
    } catch (err) {
        if (err.code === '23505') {
            return res.status(409).json({ success: false, message: 'A collection with that slug already exists' });
        }
        logger.error({ err, finalSlug }, 'Error creating collection');
        res.status(500).json({ success: false, message: 'Error creating collection' });
    }
};

const adminUpdateCollection = async (req, res) => {
    const collectionId = Number(req.params.id);
    const { title, slug, subtitle, description, collection_type, cover_path } = req.body;
    const finalSlug = slugify(slug || title);

    if (!Number.isInteger(collectionId) || !title?.trim() || !finalSlug) {
        return res.status(400).json({ success: false, message: 'Valid ID, title, and slug are required' });
    }

    const type = collection_type === 'curated' ? 'curated' : 'dynamic';
    const filterRules = parseJsonField(req.body.filter_rules, {});
    const songIds = parseJsonField(req.body.song_ids, null);

    try {
        const updates = {
            slug: finalSlug,
            title: title.trim(),
            subtitle: subtitle?.trim() || null,
            description: description?.trim() || null,
            collectionType: type,
            filterRules: type === 'dynamic' ? filterRules : {},
            updatedAt: new Date(),
        };

        if (req.file) {
            updates.coverPath = await uploadCoverToCloudinary(req.file);
        } else if (cover_path !== undefined) {
            updates.coverPath = cover_path.trim() || null;
        }

        const [updated] = await db
            .update(collections)
            .set(updates)
            .where(eq(collections.id, collectionId))
            .returning({ id: collections.id, slug: collections.slug });

        if (!updated) {
            return res.status(404).json({ success: false, message: 'Collection not found' });
        }

        if (type === 'curated' && Array.isArray(songIds)) {
            await db.delete(collectionSongs).where(eq(collectionSongs.collectionId, collectionId));
            const rows = songIds
                .map((id, idx) => ({
                    collectionId,
                    songId: Number(id),
                    positionOrder: idx,
                }))
                .filter((r) => Number.isInteger(r.songId) && r.songId > 0);

            if (rows.length > 0) {
                await db.insert(collectionSongs).values(rows).onConflictDoNothing();
            }
        }

        res.status(200).json({ success: true, data: updated, message: 'Collection updated!' });
    } catch (err) {
        if (err.code === '23505') {
            return res.status(409).json({ success: false, message: 'A collection with that slug already exists' });
        }
        logger.error({ err, collectionId }, 'Error updating collection');
        res.status(500).json({ success: false, message: 'Error updating collection' });
    }
};

const adminToggleCollection = async (req, res) => {
    const collectionId = Number(req.params.id);
    try {
        await db
            .update(collections)
            .set({ isActive: not(collections.isActive), updatedAt: new Date() })
            .where(eq(collections.id, collectionId));

        res.status(200).json({ success: true, message: 'Collection visibility toggled!' });
    } catch (err) {
        logger.error({ err, collectionId }, 'Error toggling collection');
        res.status(500).json({ success: false, message: 'Error toggling collection' });
    }
};

const adminDeleteCollection = async (req, res) => {
    const collectionId = Number(req.params.id);
    try {
        await db.delete(collections).where(eq(collections.id, collectionId));
        logger.info({ collectionId, adminId: req.user?.id }, 'Collection deleted');
        res.status(200).json({ success: true, message: 'Collection deleted!' });
    } catch (err) {
        logger.error({ err, collectionId }, 'Error deleting collection');
        res.status(500).json({ success: false, message: 'Error deleting collection' });
    }
};


export default {
    getCollections,
    getCollectionBySlug,
    adminGetCollections,
    adminGetCollectionById,
    adminCreateCollection,
    adminUpdateCollection,
    adminToggleCollection,
    adminDeleteCollection,
};