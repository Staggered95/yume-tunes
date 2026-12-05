import { eq, desc, count } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { users, songs, quotes, listeningHistory, artists } from '../../models/schema.js';
import { logger } from '../../utils/logger.js';

export const getDashboardStats = async (req, res) => {
    try {
        const [usersRes, songsRes, quotesRes, topSongs] = await Promise.all([
            db.select({ value: count() }).from(users),
            db.select({ value: count() }).from(songs),
            db.select({ value: count() }).from(quotes).where(eq(quotes.isActive, true)),
            db
                .select({
                    id: songs.id,
                    title: songs.title,
                    artist: artists.name,
                    play_count: count(listeningHistory.id),
                })
                .from(listeningHistory)
                .innerJoin(songs, eq(listeningHistory.songId, songs.id))
                .innerJoin(artists, eq(songs.artistId, artists.id))
                .groupBy(songs.id, songs.title, artists.name)
                .orderBy(desc(count(listeningHistory.id)))
                .limit(5),
        ]);

        res.status(200).json({
            success: true,
            data: {
                totalUsers: Number(usersRes[0].value),
                totalSongs: Number(songsRes[0].value),
                activeQuotes: Number(quotesRes[0].value),
                topSongs,
            },
        });
    } catch (err) {
        logger.error({ err }, 'Error fetching analytics');
        res.status(500).json({ success: false, message: 'Server error fetching analytics' });
    }
};