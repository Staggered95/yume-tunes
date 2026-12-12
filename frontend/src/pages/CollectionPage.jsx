import React, { useRef, useCallback, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useSongs } from '../context/SongContext';
import { usePagination } from '../hooks/usePagination';
import ShuffleButton from '../minicomps/ShuffleButton';
import OptionsMenu from '../minicomps/OptionsMenu';
import SkeletonCard from '../components/loading/SkeletonCard';
import { getMediaUrl } from '../utils/media';
import { formatArtists } from '../utils/songFormatters';

const CollectionPage = () => {
    const { slug } = useParams();
    const { playQueue, playShuffledQueue, appendToQueue } = useSongs();
    const [isShuffling, setIsShuffling] = useState(false);

    const {
        data: songs,
        total,
        meta,
        error,
        loading,
        hasMore,
        loadNextPage,
        fetchAll,
    } = usePagination(`/collections/${slug}`, { slim: true }, slug);

    const collection = meta?.collection;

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

    const handlePlayFrom = async (startIndex = 0) => {
        if (songs.length === 0) return;
        const sessionId = playQueue(songs, startIndex);

        if (hasMore) {
            try {
                const allSongs = await fetchAll();
                appendToQueue(allSongs, sessionId);
            } catch (err) {
                console.error('Failed to append remaining collection tracks:', err);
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
            console.error('Failed to fetch full collection shuffle queue:', err);
            playShuffledQueue(songs);
        } finally {
            setIsShuffling(false);
        }
    };

    const formatTime = (seconds) => {
        if (!seconds) return '--:--';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    if (loading && !collection) {
        return (
            <div className="min-h-screen bg-background-primary flex items-center justify-center">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-accent-primary border-t-transparent rounded-full animate-spin" />
                    <p className="text-text-secondary font-black text-xs uppercase tracking-widest">
                        Loading collection...
                    </p>
                </div>
            </div>
        );
    }

    if (error || !collection) {
        return (
            <div className="min-h-screen bg-background-primary flex flex-col items-center justify-center gap-4 px-6 text-center">
                <h1 className="text-3xl md:text-5xl font-black tracking-tighter text-text-primary">
                    Collection Not Found
                </h1>
                <p className="text-text-secondary text-sm md:text-base max-w-md">
                    This curated collection doesn&apos;t exist or is no longer active.
                </p>
                <Link
                    to="/home"
                    className="mt-2 px-6 py-2.5 rounded-full bg-accent-primary text-background-primary font-bold text-xs uppercase tracking-widest hover:scale-105 transition-transform"
                >
                    Back to Home
                </Link>
            </div>
        );
    }

    const totalTracks = total ?? songs.length;
    const bannerImage = collection.cover_path || songs[0]?.cover_path;
    const ruleTags = Array.isArray(collection.filter_rules?.tags) ? collection.filter_rules.tags : [];

    return (
        <div className="min-h-screen bg-background-primary text-text-primary pb-32 animate-fade-in">
            {/* 1. HERO BANNER HEADER */}
            <div className="relative min-h-[38vh] md:min-h-[46vh] flex items-end overflow-hidden rounded-b-3xl">
                {bannerImage ? (
                    <div
                        className="absolute inset-0 bg-cover bg-center scale-105"
                        style={{ backgroundImage: `url(${getMediaUrl(bannerImage)})` }}
                    />
                ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-accent-primary/30 via-background-secondary to-background-primary" />
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-background-primary via-background-primary/70 to-background-primary/20" />

                <div className="relative z-10 w-full max-w-7xl mx-auto px-6 md:px-12 pb-10 pt-24 flex flex-col gap-3">
                    <span className="text-[10px] md:text-xs font-black tracking-[0.3em] uppercase text-accent-primary">
                        {collection.collection_type === 'curated' ? 'Editorial Collection' : 'Curated Collection'}
                    </span>

                    <h1 className="text-4xl md:text-7xl font-black tracking-tighter leading-none text-text-primary drop-shadow-lg">
                        {collection.title}
                    </h1>

                    {collection.subtitle && (
                        <p className="text-base md:text-xl font-bold text-text-primary/90 max-w-2xl">
                            {collection.subtitle}
                        </p>
                    )}

                    {collection.description && (
                        <p className="text-xs md:text-sm text-text-secondary max-w-2xl leading-relaxed">
                            {collection.description}
                        </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 mt-2 text-xs md:text-sm font-bold text-text-secondary">
                        <span>
                            {totalTracks} {totalTracks === 1 ? 'Track' : 'Tracks'}
                        </span>

                        {ruleTags.length > 0 && (
                            <>
                                <span className="w-1 h-1 bg-text-muted rounded-full" />
                                <div className="flex flex-wrap gap-2">
                                    {ruleTags.map((tag) => (
                                        <Link
                                            key={tag}
                                            to={`/tag/${encodeURIComponent(tag)}`}
                                            className="px-2.5 py-0.5 rounded-full bg-background-secondary/80 border border-border text-[10px] md:text-xs uppercase tracking-wider text-text-secondary hover:text-accent-primary hover:border-accent-primary/50 transition-colors"
                                        >
                                            #{tag}
                                        </Link>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* 2. STICKY ACTION BAR */}
            {songs.length > 0 && (
                <div className="sticky top-16 z-20 bg-background-primary/80 backdrop-blur-md border-b border-border/50">
                    <div className="max-w-7xl mx-auto px-6 md:px-12 py-4 flex items-center gap-6">
                        <button
                            onClick={() => handlePlayFrom(0)}
                            className="w-14 h-14 bg-accent-primary text-background-primary rounded-full flex items-center justify-center hover:scale-110 active:scale-95 transition-all shadow-xl shadow-accent-primary/20 group cursor-pointer"
                            title="Play All"
                        >
                            <svg viewBox="0 0 24 24" className="w-8 h-8 ml-1 transition-transform group-hover:scale-110" fill="currentColor">
                                <path d="M8 5v14l11-7z" />
                            </svg>
                        </button>

                        <div className={isShuffling ? 'opacity-60 pointer-events-none' : ''}>
                            <ShuffleButton
                                variant="action"
                                onClick={handleShuffleAll}
                            />
                        </div>
                    </div>
                </div>
            )}

            {/* 3. TRACKLIST */}
            <div className="max-w-7xl mx-auto md:px-12 pt-8">
                {songs.length === 0 ? (
                    <div className="text-center py-20 text-text-muted italic">
                        No tracks match this collection yet.
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-[40px_1fr_40px] md:grid-cols-[40px_1fr_1fr_80px_60px] gap-2 md:gap-4 px-2 md:px-4 py-3 text-text-muted text-[10px] font-black uppercase tracking-widest border-b border-border mb-4">
                            <div className="text-center">#</div>
                            <div>Title</div>
                            <div className="hidden md:block">Anime</div>
                            <div className="hidden md:block text-right">Time</div>
                            <div className="hidden md:block text-right">Action</div>
                        </div>

                        <div className="flex flex-col gap-1">
                            {songs.map((song, index) => {
                                const isTriggerElement = index === songs.length - 9;

                                return (
                                    <div
                                        key={`col-${song.id}-${index}`}
                                        ref={isTriggerElement ? lastSongElementRef : null}
                                        onClick={() => handlePlayFrom(index)}
                                        className="group grid grid-cols-[40px_1fr_40px] md:grid-cols-[40px_1fr_1fr_80px_60px] gap-2 md:gap-4 px-2 md:px-4 py-2 md:py-3 items-center rounded-2xl hover:bg-background-secondary transition-all duration-300 cursor-pointer border border-transparent hover:border-border animate-fade-in"
                                    >
                                        <div className="text-text-muted text-xs font-bold text-center relative flex items-center justify-center">
                                            <span className="group-hover:opacity-0 transition-opacity">{index + 1}</span>
                                            <svg viewBox="0 0 24 24" className="w-4 h-4 text-accent-primary absolute opacity-0 group-hover:opacity-100 transition-all transform scale-50 group-hover:scale-100" fill="currentColor">
                                                <path d="M8 5v14l11-7z" />
                                            </svg>
                                        </div>

                                        <div className="flex items-center gap-3 md:gap-4 overflow-hidden min-w-0">
                                            <img
                                                src={getMediaUrl(song.cover_path)}
                                                alt=""
                                                loading="lazy"
                                                decoding="async"
                                                className="w-10 h-10 md:w-12 md:h-12 rounded-lg shadow-md object-cover shrink-0 bg-border/20"
                                            />
                                            <div className="flex flex-col min-w-0 overflow-hidden">
                                                <span className="text-text-primary font-bold text-sm md:text-base truncate group-hover:text-accent-primary transition-colors">
                                                    {song.title}
                                                </span>
                                                <span className="text-text-secondary text-xs md:text-sm truncate">
                                                    {formatArtists(song)}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="hidden md:block text-text-secondary text-xs md:text-sm truncate">
                                            {song.anime || '—'}
                                        </div>

                                        <div className="hidden md:block text-text-muted text-xs md:text-sm font-mono text-right">
                                            {formatTime(song.duration_seconds)}
                                        </div>

                                        <div
                                            onClick={(e) => e.stopPropagation()}
                                            className="flex items-center justify-end opacity-100 md:opacity-0 group-hover:opacity-100 transition-all"
                                        >
                                            <OptionsMenu song={song} />
                                        </div>
                                    </div>
                                );
                            })}

                            {loading && songs.length > 0 && (
                                <div className="mt-4 flex flex-col gap-2">
                                    {[...Array(5)].map((_, i) => (
                                        <SkeletonCard key={`append-${i}`} shape="list" />
                                    ))}
                                </div>
                            )}
                        </div>

                        {!hasMore && songs.length > 0 && (
                            <div className="text-center text-text-muted mt-12 italic text-sm">
                                You&apos;ve reached the end of {collection.title}.
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default CollectionPage;