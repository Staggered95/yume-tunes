import React, { useState, useEffect } from 'react';

const fmtTime = (sec) => {
    if (!sec) return '?:??';
    const m = Math.floor(sec / 60);
    const s = String(Math.round(sec) % 60).padStart(2, '0');
    return `${m}:${s}`;
};

const extractThumb = (url = '') => {
    const m = url.match(/(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/);
    return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
};

const CandidatePickerModal = ({ isOpen, onClose, track, matchData, selectedUrl, onSelect }) => {
    const [showAll, setShowAll] = useState(false);
    const [customUrl, setCustomUrl] = useState('');

    useEffect(() => {
        if (isOpen) {
            setShowAll(false);
            setCustomUrl('');
        }
    }, [isOpen, track?.key]);

    if (!isOpen || !track) return null;

    const recommended = matchData?.recommended || [];
    const all = matchData?.all || [];
    const list = showAll ? all : recommended;
    const hasMore = all.length > recommended.length;

    const handleCustomApply = (e) => {
        e.preventDefault();
        const trimmed = customUrl.trim();
        if (!/^https?:\/\/(www\.)?(youtube\.com|youtu\.be|music\.youtube\.com)\//i.test(trimmed)) return;

        onSelect({
            url: trimmed,
            title: 'Manual YouTube URL',
            channel: 'Custom Override',
            duration: null,
            thumbnail: extractThumb(trimmed),
            score: 100,
            exactTitle: true,
            isManual: true,
        });
        onClose();
    };

    return (
        <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                className="bg-background-secondary border border-border rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-5 border-b border-border flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            {track.song.songType && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-accent-primary/15 text-accent-primary">
                                    {track.song.songType}
                                </span>
                            )}
                            <h3 className="font-bold text-lg text-text-primary truncate">{track.song.title}</h3>
                        </div>
                        <p className="text-xs text-text-muted mt-1 truncate">
                            {track.artists?.map((a) => (a.asCharacter ? `${a.name} as ${a.asCharacter}` : a.name)).join(', ') || 'Unknown Artist'}
                            {matchData?.lrclib?.referenceDuration ? ` · LRCLIB ref: ${fmtTime(matchData.lrclib.referenceDuration)}` : ''}
                        </p>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-background-hover transition-colors"
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* Custom URL Input */}
                <form onSubmit={handleCustomApply} className="p-4 border-b border-border bg-background-primary/40 flex gap-2">
                    <input
                        type="url"
                        value={customUrl}
                        onChange={(e) => setCustomUrl(e.target.value)}
                        placeholder="Paste a custom YouTube URL (youtube.com or youtu.be)..."
                        className="flex-1 bg-background-secondary border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-primary"
                    />
                    <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-accent-primary text-background-primary font-bold text-xs uppercase tracking-wider hover:bg-accent-hover transition-colors shrink-0"
                    >
                        Use URL
                    </button>
                </form>

                {/* Candidate List */}
                <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-2">
                    {list.length === 0 ? (
                        <div className="text-center py-8 text-sm text-text-muted">
                            No recommended matches. Click "Show More" below or paste a custom YouTube URL.
                        </div>
                    ) : (
                        list.map((c) => {
                            const isSelected = selectedUrl === c.url;
                            return (
                                <div
                                    key={c.id || c.url}
                                    onClick={() => {
                                        onSelect(c);
                                        onClose();
                                    }}
                                    className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition-all ${
                                        isSelected
                                            ? 'border-accent-primary bg-accent-primary/10'
                                            : 'border-border bg-background-primary/40 hover:bg-background-hover'
                                    }`}
                                >
                                    <div className="relative w-24 aspect-video rounded-lg overflow-hidden bg-background-primary shrink-0 border border-border">
                                        {c.thumbnail && (
                                            <img src={c.thumbnail} alt="" className="w-full h-full object-cover" loading="lazy" />
                                        )}
                                        <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-white text-[10px] font-bold">
                                            {fmtTime(c.duration)}
                                        </span>
                                    </div>

                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <p className="text-sm font-bold text-text-primary truncate">{c.title}</p>
                                            {c.rejected ? (
                                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-error/15 text-error shrink-0">
                                                    Filtered
                                                </span>
                                            ) : (
                                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-accent-primary/15 text-accent-primary shrink-0">
                                                    {c.score}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-text-secondary truncate mt-0.5">{c.channel}</p>
                                        {c.reasons?.length > 0 && (
                                            <p className="text-[11px] text-text-muted truncate mt-0.5">
                                                {c.reasons.join(' · ')}
                                            </p>
                                        )}
                                    </div>

                                    <a
                                        href={c.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="p-2 rounded-lg text-text-muted hover:text-accent-primary hover:bg-background-secondary transition-colors shrink-0"
                                        title="Open on YouTube"
                                    >
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                        </svg>
                                    </a>
                                </div>
                            );
                        })
                    )}
                </div>

                {/* Footer: Show More Toggle */}
                {hasMore && (
                    <div className="p-3 border-t border-border bg-background-primary/40 flex justify-center">
                        <button
                            onClick={() => setShowAll((prev) => !prev)}
                            className="text-xs font-bold uppercase tracking-widest text-accent-primary hover:text-accent-hover transition-colors px-4 py-1.5"
                        >
                            {showAll ? `Show Recommended Only (${recommended.length})` : `Show More — All Top ${all.length} Results`}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default CandidatePickerModal;