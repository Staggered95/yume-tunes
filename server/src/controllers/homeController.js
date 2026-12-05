import { eq, and, asc, desc, count, inArray, sql } from 'drizzle-orm';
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
import { logger } from '../utils/logger.js';

const songSelect = {
    id: songs.id,
    title: songs.title,
    cover_path: songs.coverPath,
    file_path: songs.filePath,
    lyrics: songs.lyrics,
    song_type: songs.songType,
    artist: artists.name,
    anime: animes.title,
};

const getPublicHomeData = async (req, res) => {
    try {
        const trendingQuery = db
            .select({
                ...songSelect,
                recent_plays: count(listeningHistory.id),
            })
            .from(songs)
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .innerJoin(animes, eq(songs.animeId, animes.id))
            .leftJoin(
                listeningHistory,
                and(
                    eq(songs.id, listeningHistory.songId),
                    sql`${listeningHistory.createdAt} >= NOW() - INTERVAL '30 days'`
                )
            )
            .groupBy(
                songs.id,
                songs.title,
                songs.coverPath,
                songs.filePath,
                songs.lyrics,
                songs.songType,
                artists.name,
                animes.title
            )
            .orderBy(desc(count(listeningHistory.id)), desc(songs.id))
            .limit(21);

        const seasonQuery = db
            .select(songSelect)
            .from(songs)
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .innerJoin(animes, eq(songs.animeId, animes.id))
            .where(inArray(songs.songType, ['OP', 'ED']))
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

        const latestQuery = db
            .select(songSelect)
            .from(songs)
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .innerJoin(animes, eq(songs.animeId, animes.id))
            .orderBy(desc(songs.id))
            .limit(10);

        const [trending, thisSeason, quoteRows, banners, latest] = await Promise.all([
            trendingQuery,
            seasonQuery,
            quotesQuery,
            bannersQuery,
            latestQuery,
        ]);

        res.status(200).json({
            success: true,
            data: {
                trending,
                thisSeason,
                quotes: quoteRows,
                banners,
                latest,
            },
        });
    } catch (err) {
        logger.error({ err }, 'Error fetching public home data');
        res.status(500).json({ success: false, error: err.message });
    }
};

export default { getPublicHomeData };