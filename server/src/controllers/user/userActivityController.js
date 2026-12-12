import { eq, desc, max } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { listeningHistory, songs, artists, animes, songLyrics } from '../../models/schema.js';
import { getForYouRecommendations } from '../../services/recommendationService.js';
import { songSelectFields, songGroupByFields } from '../../utils/songSelect.js';
import { logger } from '../../utils/logger.js';
import { getUserTopTags } from '../../services/tagService.js';

export const getUserHomeData = async (req, res) => {
    const userId = req.user.id;

    try {
        const continueQuery = db
            .select({
                ...songSelectFields,
                last_played: max(listeningHistory.createdAt),
            })
            .from(listeningHistory)
            .innerJoin(songs, eq(listeningHistory.songId, songs.id))
            .leftJoin(artists, eq(songs.artistId, artists.id))
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .leftJoin(songLyrics, eq(songs.id, songLyrics.songId))
            .where(eq(listeningHistory.userId, userId))
            .groupBy(...songGroupByFields)
            .orderBy(desc(max(listeningHistory.createdAt)))
            .limit(10);

        const [continueListening, recommended, userTags] = await Promise.all([
            continueQuery,
            getForYouRecommendations(userId, 10),
            getUserTopTags(userId, 15),
        ]);

        res.status(200).json({
            success: true,
            data: {
                continueListening,
                recommended,
                tags: userTags,
            },
        });
    } catch (err) {
        logger.error({ err, userId }, 'Error fetching user home data');
        res.status(500).json({ success: false, message: 'Server error fetching user data' });
    }
};

export const getListeningHistory = async (req, res) => {
    const userId = req.user.id;

    try {
        const rows = await db
            .select({
                history_id: listeningHistory.id,
                song_id: songs.id,
                ...songSelectFields,
                created_at: listeningHistory.createdAt,
            })
            .from(listeningHistory)
            .innerJoin(songs, eq(listeningHistory.songId, songs.id))
            .leftJoin(artists, eq(songs.artistId, artists.id))
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .leftJoin(songLyrics, eq(songs.id, songLyrics.songId))
            .where(eq(listeningHistory.userId, userId))
            .orderBy(desc(listeningHistory.createdAt))
            .limit(50);

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err, userId }, 'Error fetching listening history');
        res.status(500).json({ success: false, error: err.message });
    }
};