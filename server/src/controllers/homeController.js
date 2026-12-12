import { eq, and, or, asc, desc, count, inArray, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { db } from '../config/db.js';
import {
    songs,
    artists,
    animes,
    listeningHistory,
    quotes,
    heroBanners,
} from '../models/schema.js';
import { isSlimRequest, getSongQueryConfig } from '../utils/songSelect.js';
import { logger } from '../utils/logger.js';
import { getPopularTags } from '../services/tagService.js';

const getPublicHomeData = async (req, res) => {
    const slim = isSlimRequest(req);
    const { selectFields, groupByFields, withLyricsJoin } = getSongQueryConfig(slim);

    try {
        const trendingQuery = withLyricsJoin(
            db
                .select({
                    ...selectFields,
                    recent_plays: count(listeningHistory.id),
                })
                .from(songs)
                .leftJoin(artists, eq(songs.artistId, artists.id))
                .leftJoin(animes, eq(songs.animeId, animes.id))
        )
            .leftJoin(
                listeningHistory,
                and(
                    eq(songs.id, listeningHistory.songId),
                    sql`${listeningHistory.createdAt} >= NOW() - INTERVAL '30 days'`
                )
            )
            .groupBy(...groupByFields)
            .orderBy(desc(count(listeningHistory.id)), desc(songs.id))
            .limit(21);

        const seasonQuery = withLyricsJoin(
            db
                .select(selectFields)
                .from(songs)
                .leftJoin(artists, eq(songs.artistId, artists.id))
                .leftJoin(animes, eq(songs.animeId, animes.id))
        )
            .where(
                or(
                    inArray(songs.themeType, ['OP', 'ED']),
                    inArray(songs.songType, ['OP', 'ED'])
                )
            )
            .orderBy(sql`RANDOM()`)
            .limit(14);

        const quoteFields = {
            quote_text: quotes.quoteText,
            author: quotes.author,
            anime: quotes.anime,
            quote_type: quotes.quoteType,
        };

        const quotesQuery = unionAll(
            db
                .select(quoteFields)
                .from(quotes)
                .where(and(eq(quotes.quoteType, 'normal'), eq(quotes.isActive, true)))
                .orderBy(sql`RANDOM()`)
                .limit(10),
            db
                .select(quoteFields)
                .from(quotes)
                .where(and(eq(quotes.quoteType, 'special'), eq(quotes.isActive, true)))
                .orderBy(sql`RANDOM()`)
                .limit(10)
        );

        const bannersQuery = db
            .select({
                id: heroBanners.id,
                title: heroBanners.title,
                subtitle: heroBanners.subtitle,
                image_path: heroBanners.imagePath,
                target_url: heroBanners.targetUrl,
            })
            .from(heroBanners)
            .where(eq(heroBanners.isActive, true))
            .orderBy(asc(heroBanners.displayOrder));

        const latestQuery = withLyricsJoin(
            db
                .select(selectFields)
                .from(songs)
                .leftJoin(artists, eq(songs.artistId, artists.id))
                .leftJoin(animes, eq(songs.animeId, animes.id))
        )
            .orderBy(desc(songs.id))
            .limit(10);

        const [trending, thisSeason, quoteRows, banners, latest, popularTags] = await Promise.all([
            trendingQuery,
            seasonQuery,
            quotesQuery,
            bannersQuery,
            latestQuery,
            getPopularTags(15),
        ]);

        res.status(200).json({
            success: true,
            data: {
                trending,
                thisSeason,
                quotes: quoteRows,
                banners,
                latest,
                tags: popularTags,
            },
        });
    } catch (err) {
        logger.error({ err }, 'Error fetching public home data');
        res.status(500).json({ success: false, error: err.message });
    }
};

export default { getPublicHomeData };