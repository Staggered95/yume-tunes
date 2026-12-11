import React, { useState, useEffect } from 'react';
import api from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import CandidatePickerModal from './CandidatePickerModal';

const fmtTime = (sec) => {
    if (!sec) return '?:??';
    const m = Math.floor(sec / 60);
    const s = String(Math.round(sec) % 60).padStart(2, '0');
    return `${m}:${s}`;
};

const fmtArtists = (artists = []) => {
    if (!artists.length) return 'Unknown Artist';
    return artists.map((a) => (a.asCharacter ? `${a.name} as ${a.asCharacter}` : a.name)).join(', ');
};

const IngestManager = () => {
    const { addToast } = useToast();
    const { user } = useAuth();
    const isAdmin = user?.role === 'admin';

    const [viewMode, setViewMode] = useState('search'); // 'search' | 'queue'

    // === MODERATOR SEARCH STATE ===
    const [query, setQuery] = useState('');
    const [searching, setSearching] = useState(false);
    const [animes, setAnimes] = useState([]);
    const [selectedAnime, setSelectedAnime] = useState(null);

    // Per-track match state keyed by track.key
    const [matchesByKey, setMatchesByKey] = useState({});
    const [loadingKeys, setLoadingKeys] = useState(new Set());
    const [chosenByKey, setChosenByKey] = useState({});
    const [checkedKeys, setCheckedKeys] = useState(new Set());
    const [submitting, setSubmitting] = useState(false);
    const [submittedBanner, setSubmittedBanner] = useState(null);

    // Modal state
    const [modalTrack, setModalTrack] = useState(null);

    // === ADMIN QUEUE STATE ===
    const [queueStatus, setQueueStatus] = useState('pending');
    const [queueItems, setQueueItems] = useState([]);
    const [loadingQueue, setLoadingQueue] = useState(false);

    useEffect(() => {
        if (isAdmin && viewMode === 'queue') {
            fetchQueue(queueStatus);
        }
    }, [isAdmin, viewMode, queueStatus]);

    const handleSearch = async (e) => {
        e.preventDefault();
        if (!query.trim()) return;
        setSearching(true);
        setSelectedAnime(null);
        setSubmittedBanner(null);
        try {
            const { data } = await api.get(`/ingest/search-anime?q=${encodeURIComponent(query.trim())}`);
            if (data.success) {
                setAnimes(data.data || []);
                if (!data.data?.length) addToast('No anime found on AnimeThemes', 'info');
            }
        } catch (err) {
            addToast(err.response?.data?.message || 'Search failed', 'error');
        } finally {
            setSearching(false);
        }
    };

    // Select a season and lazily match its [new] tracks (3 at a time)
    const handleSelectAnime = async (anime) => {
        setSelectedAnime(anime);
        setSubmittedBanner(null);
        const newTracks = anime.tracks.filter((t) => t.dbStatus === 'new');
        setCheckedKeys(new Set(newTracks.map((t) => t.key)));

        const toFetch = newTracks.filter((t) => !matchesByKey[t.key]);
        if (toFetch.length === 0) return;

        setLoadingKeys((prev) => {
            const next = new Set(prev);
            toFetch.forEach((t) => next.add(t.key));
            return next;
        });

        // Process in batches of 3 to stay fast without rate-limiting
        for (let i = 0; i < toFetch.length; i += 3) {
            const slice = toFetch.slice(i, i + 3);
            await Promise.all(
                slice.map(async (track) => {
                    try {
                        const { data } = await api.post('/ingest/match-track', {
                            song: track.song,
                            artists: track.artists,
                            anime: track.anime,
                        });
                        if (data.success) {
                            setMatchesByKey((prev) => ({ ...prev, [track.key]: data.data }));
                            if (data.data?.best) {
                                setChosenByKey((prev) => ({ ...prev, [track.key]: data.data.best }));
                            }
                        }
                    } catch {
                        // Leave unmatched so moderator can pick manually
                    } finally {
                        setLoadingKeys((prev) => {
                            const next = new Set(prev);
                            next.delete(track.key);
                            return next;
                        });
                    }
                })
            );
        }
    };

    const toggleTrackCheck = (key) => {
        setCheckedKeys((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const handleSubmitQueue = async () => {
        if (!selectedAnime) return;
        const items = selectedAnime.tracks
            .filter((t) => t.dbStatus === 'new' && checkedKeys.has(t.key) && chosenByKey[t.key]?.url)
            .map((t) => {
                const pick = chosenByKey[t.key];
                const lrc = matchesByKey[t.key]?.lrclib;
                return {
                    trackKey: t.key,
                    anime: t.anime,
                    song: t.song,
                    artists: t.artists,
                    youtubeUrl: pick.url,
                    youtubeTitle: pick.title,
                    youtubeChannel: pick.channel,
                    youtubeThumbnail: pick.thumbnail,
                    youtubeDuration: pick.duration,
                    matchScore: pick.score,
                    lrclibJa: lrc?.ja || null,
                    lrclibAttempted: Boolean(lrc?.lrclibAttempted),
                };
            });

        if (items.length === 0) {
            addToast('Select at least one track with a YouTube match', 'warning');
            return;
        }

        setSubmitting(true);
        try {
            const { data } = await api.post('/ingest/queue', { items });
            if (data.success) {
                addToast(data.message || 'Submitted for admin approval', 'success');
                setSubmittedBanner(`${data.insertedCount} track(s) submitted — awaiting admin's approval.`);
                // Mark submitted tracks as queued locally
                const submittedKeys = new Set(items.map((i) => i.trackKey));
                setSelectedAnime((prev) => ({
                    ...prev,
                    tracks: prev.tracks.map((t) =>
                        submittedKeys.has(t.key) ? { ...t, dbStatus: 'queued' } : t
                    ),
                }));
                setCheckedKeys(new Set());
            }
        } catch (err) {
            addToast(err.response?.data?.message || 'Submission failed', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    // === ADMIN QUEUE ACTIONS ===
    const fetchQueue = async (status) => {
        setLoadingQueue(true);
        try {
            const { data } = await api.get(`/ingest/queue?status=${status}`);
            if (data.success) setQueueItems(data.data || []);
        } catch {
            addToast('Failed to load ingest queue', 'error');
        } finally {
            setLoadingQueue(false);
        }
    };

    const updateQueueStatus = async (id, status) => {
        try {
            const { data } = await api.patch(`/ingest/queue/${id}`, { status });
            if (data.success) {
                setQueueItems((prev) =>
                    queueStatus === 'all'
                        ? prev.map((item) => (item.id === id ? { ...item, status } : item))
                        : prev.filter((item) => item.id !== id)
                );
                addToast(`Marked as ${status}`, 'success');
            }
        } catch {
            addToast('Failed to update status', 'error');
        }
    };

    const approveAllPending = async () => {
        const pending = queueItems.filter((i) => i.status === 'pending');
        try {
            await Promise.all(
                pending.map((i) => api.patch(`/ingest/queue/${i.id}`, { status: 'approved' }))
            );
            addToast(`Approved ${pending.length} track(s)`, 'success');
            fetchQueue(queueStatus);
        } catch (err) {
            addToast(err.response?.data?.message || 'Failed to approve all items', 'error');
        }
    };

    const removeQueueItem = async (id) => {
        try {
            await api.delete(`/ingest/queue/${id}`);
            setQueueItems((prev) => prev.filter((i) => i.id !== id));
            addToast('Removed from queue', 'success');
        } catch {
            addToast('Failed to delete item', 'error');
        }
    };

    const renderSeasonBadge = (anime) => {
        if (anime.status === 'complete') {
            return <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-success/15 text-success">In DB ({anime.existingCount}/{anime.totalCount})</span>;
        }
        if (anime.status === 'partial') {
            return <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-warning/15 text-warning">Partial ({anime.existingCount}/{anime.totalCount})</span>;
        }
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-accent-primary/15 text-accent-primary">New ({anime.totalCount})</span>;
    };

    return (
        <div className="animate-fade-in">
            {/* HEADER */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
                <div>
                    <h2 className="text-2xl font-bold text-text-primary tracking-tight">Ingest Pipeline</h2>
                    <p className="text-sm text-text-muted mt-1">
                        Search AnimeThemes, verify YouTube matches, and queue tracks for ingestion.
                    </p>
                </div>

                {isAdmin && (
                    <div className="flex bg-background-secondary border border-border rounded-full p-1">
                        <button
                            onClick={() => setViewMode('search')}
                            className={`px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider transition-all ${
                                viewMode === 'search' ? 'bg-accent-primary text-background-primary' : 'text-text-secondary hover:text-text-primary'
                            }`}
                        >
                            Curate Anime
                        </button>
                        <button
                            onClick={() => setViewMode('queue')}
                            className={`px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider transition-all ${
                                viewMode === 'queue' ? 'bg-accent-primary text-background-primary' : 'text-text-secondary hover:text-text-primary'
                            }`}
                        >
                            Approval Queue
                        </button>
                    </div>
                )}
            </div>

            {/* ================= MODERATOR SEARCH & CURATE VIEW ================= */}
            {viewMode === 'search' && (
                <>
                    <form onSubmit={handleSearch} className="flex gap-3 mb-6">
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search anime title (e.g. Frieren, Re:Zero, Charlotte)..."
                            className="flex-1 bg-background-secondary border border-border rounded-full py-2.5 px-5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-primary"
                        />
                        <button
                            type="submit"
                            disabled={searching}
                            className="bg-accent-primary text-background-primary px-6 py-2.5 rounded-full font-bold text-sm hover:bg-accent-hover transition-all disabled:opacity-50"
                        >
                            {searching ? 'Searching...' : 'Search'}
                        </button>
                    </form>

                    {submittedBanner && (
                        <div className="mb-6 p-4 rounded-xl bg-success/10 border border-success/30 text-success text-sm font-bold flex items-center justify-between">
                            <span>{submittedBanner}</span>
                            <button onClick={() => setSubmittedBanner(null)} className="text-xs underline">Dismiss</button>
                        </div>
                    )}

                    {/* SEASON LIST */}
                    {animes.length > 0 && !selectedAnime && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {animes.map((anime) => (
                                <div
                                    key={anime.animethemesId}
                                    onClick={() => handleSelectAnime(anime)}
                                    className="flex gap-4 p-4 rounded-2xl bg-background-secondary border border-border hover:border-accent-primary/60 cursor-pointer transition-all group"
                                >
                                    <div className="w-16 h-24 rounded-lg overflow-hidden bg-background-primary border border-border shrink-0">
                                        {anime.coverUrl && (
                                            <img src={anime.coverUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                                        )}
                                    </div>
                                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap mb-1">
                                                {renderSeasonBadge(anime)}
                                                <span className="text-[11px] text-text-muted font-bold">
                                                    {anime.format || '?'} · {anime.releaseYear || '?'}
                                                </span>
                                            </div>
                                            <h3 className="font-bold text-text-primary group-hover:text-accent-primary transition-colors line-clamp-2">
                                                {anime.title}
                                            </h3>
                                            {anime.titleEnglish && anime.titleEnglish !== anime.title && (
                                                <p className="text-xs text-text-muted truncate mt-0.5">{anime.titleEnglish}</p>
                                            )}
                                        </div>
                                        {anime.queuedCount > 0 && (
                                            <p className="text-[11px] text-warning font-bold mt-1">
                                                {anime.queuedCount} track(s) awaiting approval
                                            </p>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* SELECTED SEASON — SIDE-BY-SIDE TRACK COMPARISON */}
                    {selectedAnime && (
                        <div className="bg-background-secondary border border-border rounded-2xl overflow-hidden shadow-xl">
                            <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-4 bg-background-primary/40">
                                <div className="flex items-center gap-3">
                                    <button
                                        onClick={() => setSelectedAnime(null)}
                                        className="px-3 py-1.5 rounded-lg bg-background-secondary border border-border text-xs font-bold text-text-secondary hover:text-text-primary"
                                    >
                                        ← Seasons
                                    </button>
                                    <div>
                                        <h3 className="font-bold text-text-primary">{selectedAnime.title}</h3>
                                        <p className="text-xs text-text-muted">
                                            Click any YouTube match to inspect top 10 results or paste a custom link.
                                        </p>
                                    </div>
                                </div>

                                <button
                                    onClick={handleSubmitQueue}
                                    disabled={submitting || checkedKeys.size === 0}
                                    className="bg-accent-primary text-background-primary px-5 py-2 rounded-full font-bold text-xs uppercase tracking-wider hover:bg-accent-hover transition-all disabled:opacity-40"
                                >
                                    {submitting ? 'Submitting...' : `Submit ${checkedKeys.size} Track(s) for Approval`}
                                </button>
                            </div>

                            <div className="divide-y divide-border">
                                {selectedAnime.tracks.map((track) => {
                                    const isNew = track.dbStatus === 'new';
                                    const isLoading = loadingKeys.has(track.key);
                                    const pick = chosenByKey[track.key];
                                    const lrc = matchesByKey[track.key]?.lrclib;
                                    const suspicious = pick && (!pick.exactTitle || pick.score < 45 || track.artists.length === 0);

                                    return (
                                        <div
                                            key={track.key}
                                            className={`p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center ${!isNew ? 'opacity-55' : ''}`}
                                        >
                                            {/* Left: Intended AnimeThemes Track */}
                                            <div className="lg:col-span-5 flex items-start gap-3 min-w-0">
                                                <input
                                                    type="checkbox"
                                                    disabled={!isNew}
                                                    checked={checkedKeys.has(track.key)}
                                                    onChange={() => toggleTrackCheck(track.key)}
                                                    className="mt-1 accent-accent-primary w-4 h-4 shrink-0"
                                                />
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        {track.song.songType && (
                                                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-accent-primary/15 text-accent-primary">
                                                                {track.song.songType}
                                                            </span>
                                                        )}
                                                        <span className="font-bold text-sm text-text-primary truncate">{track.song.title}</span>
                                                    </div>
                                                    <p className="text-xs text-text-secondary truncate mt-0.5">
                                                        {fmtArtists(track.artists)}
                                                    </p>
                                                    {lrc && (
                                                        <p className="text-[11px] text-text-muted mt-0.5">
                                                            LRCLIB: {lrc.ja ? 'Synced JA' : 'No lyrics'}
                                                            {lrc.referenceDuration ? ` · ${fmtTime(lrc.referenceDuration)}` : ''}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Right: "Will Fetch" YouTube Match */}
                                            <div className="lg:col-span-7">
                                                {track.dbStatus === 'exists' ? (
                                                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-success/15 text-success">
                                                        Already in Database
                                                    </span>
                                                ) : track.dbStatus === 'queued' ? (
                                                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-warning/15 text-warning">
                                                        Awaiting Admin Approval
                                                    </span>
                                                ) : isLoading ? (
                                                    <div className="text-xs text-text-muted animate-pulse">Searching YouTube & LRCLIB...</div>
                                                ) : pick ? (
                                                    <div
                                                        onClick={() => setModalTrack(track)}
                                                        className={`flex items-center gap-3 p-2 rounded-xl border cursor-pointer transition-all hover:border-accent-primary ${
                                                            suspicious
                                                                ? 'border-warning/60 bg-warning/5'
                                                                : 'border-border bg-background-primary/40'
                                                        }`}
                                                    >
                                                        <div className="relative w-20 aspect-video rounded-md overflow-hidden bg-background-primary shrink-0">
                                                            {pick.thumbnail && (
                                                                <img src={pick.thumbnail} alt="" className="w-full h-full object-cover" loading="lazy" />
                                                            )}
                                                            {pick.duration && (
                                                                <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-white text-[9px] font-bold">
                                                                    {fmtTime(pick.duration)}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <p className="text-xs font-bold text-text-primary truncate">{pick.title}</p>
                                                                {suspicious && (
                                                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-warning/20 text-warning shrink-0">
                                                                        Check
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-[11px] text-text-secondary truncate">{pick.channel}</p>
                                                        </div>
                                                        <a
                                                            href={pick.url}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="p-1.5 text-text-muted hover:text-accent-primary shrink-0"
                                                            title="Open YouTube"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                                            </svg>
                                                        </a>
                                                    </div>
                                                ) : (
                                                    <button
                                                        onClick={() => setModalTrack(track)}
                                                        className="px-3 py-1.5 rounded-lg border border-dashed border-border text-xs font-bold text-text-secondary hover:border-accent-primary hover:text-accent-primary"
                                                    >
                                                        No auto-match — Pick Manually
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* ================= ADMIN APPROVAL QUEUE VIEW ================= */}
            {isAdmin && viewMode === 'queue' && (
                <div>
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                        <div className="flex gap-2 flex-wrap">
                            {['pending', 'approved', 'completed', 'rejected', 'all'].map((st) => (
                                <button
                                    key={st}
                                    onClick={() => setQueueStatus(st)}
                                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider border transition-all ${
                                        queueStatus === st
                                            ? 'bg-accent-primary/15 text-accent-primary border-accent-primary/40'
                                            : 'bg-background-secondary text-text-secondary border-border hover:text-text-primary'
                                    }`}
                                >
                                    {st}
                                </button>
                            ))}
                        </div>

                        {queueStatus === 'pending' && queueItems.length > 0 && (
                            <button
                                onClick={approveAllPending}
                                className="px-4 py-1.5 rounded-full bg-success text-background-primary text-xs font-bold uppercase tracking-wider hover:opacity-90"
                            >
                                Approve All ({queueItems.length})
                            </button>
                        )}
                    </div>

                    <div className="bg-background-secondary border border-border rounded-2xl overflow-hidden shadow-xl">
                        {loadingQueue ? (
                            <div className="p-10 text-center text-text-muted animate-pulse">Loading queue...</div>
                        ) : queueItems.length === 0 ? (
                            <div className="p-10 text-center text-text-muted text-sm">
                                No {queueStatus} items in queue.
                            </div>
                        ) : (
                            <div className="divide-y divide-border">
                                {queueItems.map((item) => (
                                    <div key={item.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-20 aspect-video rounded-lg overflow-hidden bg-background-primary border border-border shrink-0">
                                                {item.youtubeThumbnail && (
                                                    <img src={item.youtubeThumbnail} alt="" className="w-full h-full object-cover" />
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-bold text-sm text-text-primary truncate">
                                                        {item.songPayload?.title}
                                                    </span>
                                                    <span className="text-[11px] text-text-muted">
                                                        ({item.animePayload?.title})
                                                    </span>
                                                </div>
                                                <a
                                                    href={item.youtubeUrl}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="text-xs text-accent-primary hover:underline truncate block mt-0.5"
                                                >
                                                    {item.youtubeTitle || item.youtubeUrl}
                                                </a>
                                                <p className="text-[11px] text-text-muted mt-0.5">
                                                    By {item.submittedByUsername || 'staff'} · {item.youtubeChannel || 'YouTube'} · {fmtTime(item.youtubeDuration)}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0">
                                            {item.status !== 'approved' && item.status !== 'completed' && (
                                                <button
                                                    onClick={() => updateQueueStatus(item.id, 'approved')}
                                                    className="px-3 py-1.5 rounded-lg bg-success/15 text-success text-xs font-bold hover:bg-success/25"
                                                >
                                                    Approve
                                                </button>
                                            )}
                                            {item.status === 'pending' && (
                                                <button
                                                    onClick={() => updateQueueStatus(item.id, 'rejected')}
                                                    className="px-3 py-1.5 rounded-lg bg-warning/15 text-warning text-xs font-bold hover:bg-warning/25"
                                                >
                                                    Reject
                                                </button>
                                            )}
                                            <button
                                                onClick={() => removeQueueItem(item.id)}
                                                className="px-3 py-1.5 rounded-lg bg-error/15 text-error text-xs font-bold hover:bg-error/25"
                                            >
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* OVERRIDE MODAL */}
            <CandidatePickerModal
                isOpen={Boolean(modalTrack)}
                onClose={() => setModalTrack(null)}
                track={modalTrack}
                matchData={modalTrack ? matchesByKey[modalTrack.key] : null}
                selectedUrl={modalTrack ? chosenByKey[modalTrack.key]?.url : null}
                onSelect={(candidate) => {
                    if (!modalTrack) return;
                    setChosenByKey((prev) => ({ ...prev, [modalTrack.key]: candidate }));
                }}
            />
        </div>
    );
};

export default IngestManager;