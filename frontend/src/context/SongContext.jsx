import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from "react";
import { usePlayback } from "./PlaybackContext";
import api from "../api/axios";
import { getMediaUrl } from "../utils/media";

const SongContext = createContext();

const shuffleArray = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

export const SongProvider = ({ children }) => {
    const [queue, setQueue] = useState([]);
    const [originalQueue, setOriginalQueue] = useState([]);
    const [isShuffle, setIsShuffle] = useState(false);
    const [currentIndex, setCurrentIndex] = useState(-1);
    const [loading] = useState(false);

    // Lazy detail cache & state (lyrics, tags, genres, etc.)
    const detailsCacheRef = useRef(new Map());
    const [currentSongDetails, setCurrentSongDetails] = useState(null);
    const [isDetailsLoading, setIsDetailsLoading] = useState(false);

    // Tracks active queue session so stale background appends don't pollute a newer queue
    const queueSessionRef = useRef(0);
    const isShuffleRef = useRef(false);

    useEffect(() => {
        isShuffleRef.current = isShuffle;
    }, [isShuffle]);

    const rawCurrentSong = queue[currentIndex] || null;
    const currentSongId = rawCurrentSong?.id ?? null;

    const currentSong = useMemo(() => {
        if (!rawCurrentSong) return null;
        const cached = detailsCacheRef.current.get(rawCurrentSong.id);
        const details = currentSongDetails?.id === rawCurrentSong.id ? currentSongDetails : cached;
        return details ? { ...rawCurrentSong, ...details } : rawCurrentSong;
    }, [rawCurrentSong, currentSongDetails]);

    const { audioRef, isEnded, playSong, togglePlay } = usePlayback();

    // Fetch full song details (lyrics, tags, etc.) lazily whenever the active track changes
    useEffect(() => {
        if (!currentSongId) {
            setCurrentSongDetails(null);
            setIsDetailsLoading(false);
            return;
        }

        const cached = detailsCacheRef.current.get(currentSongId);
        if (cached) {
            setCurrentSongDetails(cached);
            setIsDetailsLoading(false);
            return;
        }

        const controller = new AbortController();
        setCurrentSongDetails(null);
        setIsDetailsLoading(true);

        api.get(`/songs/${currentSongId}`, { signal: controller.signal })
            .then(({ data }) => {
                if (data?.success && data.data) {
                    detailsCacheRef.current.set(currentSongId, data.data);
                    setCurrentSongDetails(data.data);
                }
            })
            .catch((err) => {
                if (err.name === "CanceledError" || err.code === "ERR_CANCELED") return;
                console.error("Failed to fetch song details:", err);
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setIsDetailsLoading(false);
                }
            });

        return () => controller.abort();
    }, [currentSongId]);

    const logTelemetry = useCallback(async (song, listenedSecs, totalSecs, skipped) => {
        if (!song || listenedSecs < 5) return;

        try {
            api.post('/user/telemetry', {
                songID: song.id,
                listenedSeconds: Math.floor(listenedSecs),
                durationSeconds: Math.floor(totalSecs),
                wasSkipped: skipped
            });
        } catch (err) {
            console.error("Telemetry failed", err);
        }
    }, []);

    const playQueue = useCallback((newQueue, startingIndex = 0) => {
        if (!newQueue || newQueue.length === 0) return null;

        queueSessionRef.current += 1;
        setQueue(newQueue);
        setOriginalQueue(newQueue);
        setCurrentIndex(startingIndex);
        setIsShuffle(false);

        const songToPlay = newQueue[startingIndex];
        if (songToPlay) {
            playSong(getMediaUrl(songToPlay.file_path, 'audio'));
        }

        return queueSessionRef.current;
    }, [playSong]);

    const playShuffledQueue = useCallback((newSongs) => {
        if (!newSongs || newSongs.length === 0) return null;

        queueSessionRef.current += 1;
        const shuffled = shuffleArray(newSongs);

        setOriginalQueue(newSongs);
        setQueue(shuffled);
        setCurrentIndex(0);
        setIsShuffle(true);

        const songToPlay = shuffled[0];
        if (songToPlay) {
            playSong(getMediaUrl(songToPlay.file_path, 'audio'));
        }

        return queueSessionRef.current;
    }, [playSong]);

    // Appends remaining paginated tracks to the active queue without interrupting playback
    const appendToQueue = useCallback((moreSongs, sessionId) => {
        if (!moreSongs || moreSongs.length === 0) return;
        if (sessionId !== undefined && sessionId !== queueSessionRef.current) return;

        setOriginalQueue((prev) => {
            const existingIds = new Set(prev.map((s) => s.id));
            const additions = moreSongs.filter((s) => !existingIds.has(s.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
        });

        setQueue((prev) => {
            const existingIds = new Set(prev.map((s) => s.id));
            const additions = moreSongs.filter((s) => !existingIds.has(s.id));
            if (additions.length === 0) return prev;
            const toAppend = isShuffleRef.current ? shuffleArray(additions) : additions;
            return [...prev, ...toAppend];
        });
    }, []);

    const addToQueue = useCallback((song) => {
        if (queue.length === 0) {
            playQueue([song], 0);
            return;
        }

        setQueue((prevQueue) => {
            if (prevQueue.some((s) => s.id === song.id)) return prevQueue;
            return [...prevQueue, song];
        });

        setOriginalQueue((prevQueue) => {
            if (prevQueue.some((s) => s.id === song.id)) return prevQueue;
            return [...prevQueue, song];
        });
    }, [queue.length, playQueue]);

    const toggleShuffle = useCallback(() => {
        if (queue.length === 0) return;
        const newShuffleState = !isShuffle;
        const activeSong = queue[currentIndex];

        if (newShuffleState) {
            const remainingSongs = shuffleArray(queue.filter((_, idx) => idx !== currentIndex));
            setQueue(activeSong ? [activeSong, ...remainingSongs] : remainingSongs);
            setCurrentIndex(0);
        } else if (originalQueue.length > 0) {
            const originalIndex = originalQueue.findIndex((s) => s.id === activeSong?.id);
            setQueue(originalQueue);
            setCurrentIndex(originalIndex !== -1 ? originalIndex : 0);
        }

        setIsShuffle(newShuffleState);
    }, [isShuffle, queue, originalQueue, currentIndex]);

    const playNextInQueue = useCallback((song) => {
        if (queue.length === 0) {
            playQueue([song], 0);
            return;
        }

        const newQueue = [...queue];
        let newIndex = currentIndex;
        const existingIndex = newQueue.findIndex((s) => s.id === song.id);

        if (existingIndex !== -1) {
            if (existingIndex === currentIndex) return;
            newQueue.splice(existingIndex, 1);
            if (existingIndex < currentIndex) {
                newIndex--;
            }
        }

        newQueue.splice(newIndex + 1, 0, song);
        setQueue(newQueue);
        if (newIndex !== currentIndex) {
            setCurrentIndex(newIndex);
        }
    }, [queue, currentIndex, playQueue]);

    const reorderQueue = useCallback((startIndex, endIndex) => {
        if (startIndex === endIndex) return;

        setQueue((prevQueue) => {
            const newQueue = [...prevQueue];
            const [draggedItem] = newQueue.splice(startIndex, 1);
            newQueue.splice(endIndex, 0, draggedItem);
            return newQueue;
        });

        setCurrentIndex((prevIndex) => {
            if (startIndex === prevIndex) return endIndex;
            if (startIndex < prevIndex && endIndex >= prevIndex) return prevIndex - 1;
            if (startIndex > prevIndex && endIndex <= prevIndex) return prevIndex + 1;
            return prevIndex;
        });
    }, []);

    const nextSong = useCallback((isManualSkip = true) => {
        if (queue.length === 0) return;
        const audioNode = audioRef.current;
        if (isManualSkip && currentSong && audioNode) {
            logTelemetry(currentSong, audioNode.currentTime, audioNode.duration, true);
        }

        const nextIdx = (currentIndex + 1) % queue.length;
        const nextSongObj = queue[nextIdx];
        setCurrentIndex(nextIdx);
        if (nextSongObj) {
            playSong(getMediaUrl(nextSongObj.file_path, 'audio'));
        }
    }, [queue, currentIndex, currentSong, audioRef, logTelemetry, playSong]);

    const prevSong = useCallback((isManualSkip = true) => {
        if (queue.length === 0) return;
        const audioNode = audioRef.current;
        if (isManualSkip && currentSong && audioNode) {
            logTelemetry(currentSong, audioNode.currentTime, audioNode.duration, true);
        }

        const prevIdx = (currentIndex - 1 + queue.length) % queue.length;
        const prevSongObj = queue[prevIdx];
        setCurrentIndex(prevIdx);
        if (prevSongObj) {
            playSong(getMediaUrl(prevSongObj.file_path, 'audio'));
        }
    }, [queue, currentIndex, currentSong, audioRef, logTelemetry, playSong]);

    useEffect(() => {
        const audioNode = audioRef.current;
        if (isEnded && currentSong && audioNode) {
            logTelemetry(currentSong, audioNode.duration, audioNode.duration, false);
            nextSong(false);
        }
    }, [isEnded]);

    useEffect(() => {
        if ('mediaSession' in navigator && currentSong) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: currentSong.title,
                artist: currentSong.artist,
                album: currentSong.anime || 'YumeTunes',
                artwork: [
                    { src: getMediaUrl(currentSong.cover_path), sizes: '512x512', type: 'image/jpeg' }
                ]
            });

            navigator.mediaSession.setActionHandler('play', () => togglePlay());
            navigator.mediaSession.setActionHandler('pause', () => togglePlay());
            navigator.mediaSession.setActionHandler('previoustrack', () => prevSong());
            navigator.mediaSession.setActionHandler('nexttrack', () => nextSong());
        }

        return () => {
            if ('mediaSession' in navigator) {
                navigator.mediaSession.setActionHandler('play', null);
                navigator.mediaSession.setActionHandler('pause', null);
                navigator.mediaSession.setActionHandler('previoustrack', null);
                navigator.mediaSession.setActionHandler('nexttrack', null);
            }
        };
    }, [currentSong, togglePlay, prevSong, nextSong]);

    const values = useMemo(() => ({
        queue,
        currentIndex,
        currentSong,
        isDetailsLoading,
        isShuffle,
        loading,
        playQueue,
        playShuffledQueue,
        appendToQueue,
        nextSong,
        prevSong,
        toggleShuffle,
        addToQueue,
        reorderQueue,
        playNextInQueue,
    }), [
        queue,
        currentIndex,
        currentSong,
        isDetailsLoading,
        isShuffle,
        loading,
        playQueue,
        playShuffledQueue,
        appendToQueue,
        nextSong,
        prevSong,
        toggleShuffle,
        addToQueue,
        reorderQueue,
        playNextInQueue,
    ]);

    return (
        <SongContext.Provider value={values}>
            {children}
        </SongContext.Provider>
    );
};

export const useSongs = () => {
    const context = useContext(SongContext);
    if (!context) {
        throw new Error("useSongs must be within a SongProvider");
    }
    return context;
};