import { eq, desc, max } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { listeningHistory, songs, artists, animes } from '../../models/schema.js';
import { getForYouRecommendations } from '../../services/recommendationService.js';
import { logger } from '../../utils/logger.js';

export const getUserHomeData = async (req, res) => {
    const userId = req.user.id;

    try {
        const continueQuery = db
            .select({
                id: songs.id,
                title: songs.title,
                cover_path: songs.coverPath,
                lyrics: songs.lyrics,
                file_path: songs.filePath,
                artist: artists.name,
                anime: animes.title,
                last_played: max(listeningHistory.createdAt),
            })
            .from(listeningHistory)
            .innerJoin(songs, eq(listeningHistory.songId, songs.id))
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .innerJoin(animes, eq(songs.animeId, animes.id))
            .where(eq(listeningHistory.userId, userId))
            .groupBy(
                songs.id,
                songs.title,
                songs.coverPath,
                songs.lyrics,
                songs.filePath,
                artists.name,
                animes.title
            )
            .orderBy(desc(max(listeningHistory.createdAt)))
            .limit(10);

        const [continueListening, recommended] = await Promise.all([
            continueQuery,
            getForYouRecommendations(userId, 10),
        ]);

        res.status(200).json({
            success: true,
            data: {
                continueListening,
                recommended,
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
                title: songs.title,
                cover_path: songs.coverPath,
                artist: artists.name,
                anime: animes.title,
                created_at: listeningHistory.createdAt,
            })
            .from(listeningHistory)
            .innerJoin(songs, eq(listeningHistory.songId, songs.id))
            .innerJoin(artists, eq(songs.artistId, artists.id))
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .where(eq(listeningHistory.userId, userId))
            .orderBy(desc(listeningHistory.createdAt))
            .limit(50);

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err, userId }, 'Error fetching listening history');
        res.status(500).json({ success: false, error: err.message });
    }
};