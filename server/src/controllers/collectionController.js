import { eq, and, or, asc, desc, inArray, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import {
    collections,
    collectionSongs,
    songs,
    animes,
    artists,
} from '../models/schema.js';
import { isSlimRequest, getSongQueryConfig } from '../utils/songSelect.js';
import { logger } from '../utils/logger.js';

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

export default {
    getCollections,
    getCollectionBySlug,
};