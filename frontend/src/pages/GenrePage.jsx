import React, { useRef, useCallback, useState } from 'react';
import { useParams } from 'react-router-dom';
import SongCard from '../components/SongCard';
import SkeletonCard from '../components/loading/SkeletonCard';
import { usePagination } from '../hooks/usePagination';
import { useSongs } from '../context/SongContext';
import ShuffleButton from '../minicomps/ShuffleButton';

const GenrePage = () => {
    const { genreName } = useParams();
    const { playQueue, playShuffledQueue, appendToQueue } = useSongs();
    const [isShuffling, setIsShuffling] = useState(false);

    const {
        data: songs,
        total,
        loading,
        hasMore,
        loadNextPage,
        fetchAll,
    } = usePagination('/songs/search', { genre: genreName, slim: true }, genreName);

    const observer = useRef();
    const lastSongElementRef = useCallback((node) => {
        if (loading) return;
        if (observer.current) observer.current.disconnect();

        observer.current = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting && hasMore) {
                loadNextPage();
            }
        });

        if (node) observer.current.observe(node);
    }, [loading, hasMore, loadNextPage]);

    const handlePlayAll = async () => {
        if (songs.length === 0) return;
        const sessionId = playQueue(songs, 0);

        if (hasMore) {
            try {
                const allSongs = await fetchAll();
                appendToQueue(allSongs, sessionId);
            } catch (err) {
                console.error('Failed to append remaining genre tracks:', err);
            }
        }
    };

    const handleShuffleAll = async () => {
        if (songs.length === 0 || isShuffling) return;

        if (!hasMore) {
            playShuffledQueue(songs);
            return;
        }

        setIsShuffling(true);
        try {
            const allSongs = await fetchAll();
            playShuffledQueue(allSongs.length > 0 ? allSongs : songs);
        } catch (err) {
            console.error('Failed to fetch full genre shuffle queue:', err);
            playShuffledQueue(songs);
        } finally {
            setIsShuffling(false);
        }
    };

    const totalTracks = total ?? songs.length;

    if (loading && songs.length === 0) return (
        <div className="p-4 md:p-8 pt-24 min-h-screen">
            <div className="h-12 w-64 bg-border/40 rounded-lg animate-pulse mb-8" />
            <div className="flex flex-wrap gap-4 md:gap-6 justify-center sm:justify-start">
                {[...Array(15)].map((_, i) => <SkeletonCard key={i} shape="responsive_square" />)}
            </div>
        </div>
    );

    return (
        <div className="p-4 md:p-8 pt-24 animate-fade-in pb-32 min-h-screen">
            <header className="mb-8 md:mb-12">
                <h1 className="text-4xl md:text-6xl font-black text-text-primary mb-2 uppercase tracking-tighter">
                    {genreName}
                </h1>
                <p className="text-text-secondary italic text-sm md:text-base font-medium mb-6">
                    {totalTracks} {totalTracks === 1 ? 'track' : 'tracks'}
                </p>

                {songs.length > 0 && (
                    <div className="flex items-center gap-4 md:gap-6">
                        <button
                            onClick={handlePlayAll}
                            className="w-12 h-12 md:w-14 md:h-14 bg-accent-primary text-background-primary rounded-full flex items-center justify-center hover:scale-110 active:scale-95 transition-all shadow-xl shadow-accent-primary/20 group cursor-pointer"
                        >
                            <svg viewBox="0 0 24 24" className="w-6 h-6 md:w-8 md:h-8 ml-1 transition-transform group-hover:scale-110" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                        </button>

                        <div className={isShuffling ? 'opacity-60 pointer-events-none' : ''}>
                            <ShuffleButton
                                variant="action"
                                onClick={handleShuffleAll}
                            />
                        </div>
                    </div>
                )}
            </header>

            <div className="flex flex-wrap gap-4 md:gap-6 justify-center sm:justify-start">
                {songs.map((song, index) => {
                    const isTriggerElement = index === songs.length - 9;

                    return (
                        <div key={song.id} ref={isTriggerElement ? lastSongElementRef : null} className="animate-fade-in">
                            <SongCard
                                song={song}
                                queue={songs}
                                index={index}
                                shape="responsive_square"
                            />
                        </div>
                    );
                })}

                {loading && songs.length > 0 && (
                    <div className="flex gap-4 md:gap-6">
                        {[...Array(5)].map((_, i) => <SkeletonCard key={`append-${i}`} shape="responsive_square" />)}
                    </div>
                )}
            </div>

            {!hasMore && songs.length > 0 && (
                <div className="text-center text-text-muted mt-12 mb-8 italic text-sm">
                    You&apos;ve reached the end of the {genreName} collection.
                </div>
            )}
        </div>
    );
};

export default GenrePage;