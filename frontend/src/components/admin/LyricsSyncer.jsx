import React, { useState, useRef, useEffect } from 'react';
import { useToast } from '../../context/ToastContext';
import api from '../../api/axios';
import { getMediaUrl } from '../../utils/media';

const LANG_TABS = [
    { key: 'ja', label: 'Japanese' },
    { key: 'romaji', label: 'Romaji' },
    { key: 'en', label: 'English' },
];

const QUICK_SHIFTS = [-1, -0.5, -0.1, 0.1, 0.5, 1];

const formatLrcTime = (timeInSeconds) => {
    const safe = Math.max(0, timeInSeconds || 0);
    const totalCs = Math.round(safe * 100);
    const min = Math.floor(totalCs / 6000);
    const sec = Math.floor((totalCs % 6000) / 100);
    const cs = totalCs % 100;
    return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
};

const shiftLrcText = (rawText, deltaSeconds) => {
    if (!rawText || !deltaSeconds) return rawText;
    return rawText.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, (_, m, s, frac = '00') => {
        const div = frac.length === 3 ? 1000 : 100;
        const current = parseInt(m, 10) * 60 + parseInt(s, 10) + parseInt(frac, 10) / div;
        return formatLrcTime(Math.max(0, current + deltaSeconds));
    });
};

const parseLrcText = (rawText) => {
    const lines = rawText.split('\n');
    const parsed = [];
    const lrcRegex = /^\[(\d{2}):(\d{2}\.\d{2,3})\](.*)/;

    lines.forEach((line) => {
        const match = line.match(lrcRegex);
        if (match) {
            const minutes = parseInt(match[1], 10);
            const seconds = parseFloat(match[2]);
            parsed.push({
                time: minutes * 60 + seconds,
                text: match[3].trim(),
            });
        } else if (line.trim().length > 0) {
            parsed.push({ time: null, text: line.trim() });
        }
    });

    return parsed;
};

const serializeSyncLines = (lines) =>
    lines.map((line) => `${formatLrcTime(line.time || 0)} ${line.text}`).join('\n');

const LyricsSyncer = ({ songId, songTitle, songArtist, audioUrl, initialLyrics, onCancel, onSaveSuccess }) => {
    const { addToast } = useToast();

    const [phase, setPhase] = useState(1);
    const [activeLang, setActiveLang] = useState('romaji');
    const [lyricsMap, setLyricsMap] = useState(() => {
        if (typeof initialLyrics === 'object' && initialLyrics !== null) {
            return {
                ja: initialLyrics.ja || '',
                romaji: initialLyrics.romaji || '',
                en: initialLyrics.en || '',
            };
        }
        return { ja: '', romaji: initialLyrics || '', en: '' };
    });

    const [syncLines, setSyncLines] = useState([]);
    const [activeIndex, setActiveIndex] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isGenerating, setIsGenerating] = useState(false);

    const [customShift, setCustomShift] = useState('');
    const [shiftAllLangs, setShiftAllLangs] = useState(true);

    const audioRef = useRef(null);
    const activeLineRef = useRef(null);

    const rawText = lyricsMap[activeLang];
    const setRawText = (val) => setLyricsMap((prev) => ({ ...prev, [activeLang]: val }));

    const applyShift = (deltaSeconds) => {
        if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) return;

        if (phase === 1) {
            setLyricsMap((prev) => {
                if (shiftAllLangs) {
                    return {
                        ja: shiftLrcText(prev.ja, deltaSeconds),
                        romaji: shiftLrcText(prev.romaji, deltaSeconds),
                        en: shiftLrcText(prev.en, deltaSeconds),
                    };
                }
                return {
                    ...prev,
                    [activeLang]: shiftLrcText(prev[activeLang], deltaSeconds),
                };
            });
            const sign = deltaSeconds > 0 ? '+' : '';
            addToast(
                `Shifted ${shiftAllLangs ? 'all languages' : activeLangLabel} by ${sign}${deltaSeconds}s`,
                'info'
            );
        } else {
            setSyncLines((prev) =>
                prev.map((line) =>
                    line.time !== null
                        ? { ...line, time: Math.max(0, line.time + deltaSeconds) }
                        : line
                )
            );
        }
    };

    const handleCustomShiftSubmit = (e) => {
        e.preventDefault();
        const parsed = parseFloat(customShift);
        if (!Number.isFinite(parsed) || parsed === 0) {
            return addToast('Enter a non-zero offset in seconds (e.g. -1.5 or 0.25)', 'error');
        }
        applyShift(parsed);
        setCustomShift('');
    };

    const handleStartSync = () => {
        if (!rawText.trim()) return addToast('Please paste some lyrics first', 'error');

        const parsedLines = parseLrcText(rawText);
        setSyncLines(parsedLines);

        const firstUnsynced = parsedLines.findIndex((l) => l.time === null);
        setActiveIndex(firstUnsynced !== -1 ? firstUnsynced : parsedLines.length);

        setPhase(2);
    };

    const handleBackToEdit = () => {
        setLyricsMap((prev) => ({ ...prev, [activeLang]: serializeSyncLines(syncLines) }));
        setPhase(1);
    };

    useEffect(() => {
        if (activeLineRef.current) {
            activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [activeIndex]);

    // Keyboard controls
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (phase !== 2) return;
            const tag = e.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;

            if (e.code === 'ArrowLeft') {
                e.preventDefault();
                scrubAudio(-5);
            }
            if (e.code === 'ArrowRight') {
                e.preventDefault();
                scrubAudio(5);
            }
            if (e.code === 'ArrowUp') {
                e.preventDefault();
                moveIndex(-1);
            }
            if (e.code === 'ArrowDown') {
                e.preventDefault();
                moveIndex(1);
            }
            if (e.code === 'Space') {
                e.preventDefault();
                if (!isPlaying) {
                    togglePlay();
                } else if (activeIndex < syncLines.length) {
                    stampTime();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [phase, activeIndex, isPlaying, syncLines]);

    const scrubAudio = (amount) => {
        if (audioRef.current) {
            audioRef.current.currentTime = Math.max(
                0,
                Math.min(audioRef.current.duration, audioRef.current.currentTime + amount)
            );
        }
    };

    const moveIndex = (direction) => {
        setActiveIndex((prev) => Math.max(0, Math.min(syncLines.length - 1, prev + direction)));
    };

    const stampTime = () => {
        if (!audioRef.current) return;

        if (activeIndex >= syncLines.length) {
            addToast('All lines are already synced!', 'info');
            return;
        }

        const currentTime = audioRef.current.currentTime;

        setSyncLines((prev) => {
            const newLines = [...prev];
            if (newLines[activeIndex]) {
                newLines[activeIndex].time = currentTime;
            }
            return newLines;
        });

        setActiveIndex((prev) => prev + 1);
    };

    const togglePlay = () => {
        if (!audioRef.current) return;
        if (isPlaying) audioRef.current.pause();
        else audioRef.current.play();
        setIsPlaying(!isPlaying);
    };

    const handleAutoGenerate = async () => {
        setIsGenerating(true);
        addToast('Summoning lyrics...', 'info');

        try {
            const queryParams = new URLSearchParams({ title: songTitle, artist: songArtist }).toString();
            const { data } = await api.get(`/admin/songs/auto-lyrics?${queryParams}`);

            if (data.success && data.lyrics) {
                setRawText(data.lyrics);
                addToast('Lyrics successfully generated!', 'success');
            } else {
                addToast(data.message || 'Could not find/generate lyrics', 'error');
            }
        } catch (err) {
            addToast('Network error during generation', 'error');
        } finally {
            setIsGenerating(false);
        }
    };

    const handleSave = async () => {
        setIsSaving(true);
        const updatedMap =
            phase === 2
                ? { ...lyricsMap, [activeLang]: serializeSyncLines(syncLines) }
                : lyricsMap;

        try {
            const { data } = await api.put(`/admin/songs/${songId}/lyrics`, {
                ja: updatedMap.ja.trim() || null,
                romaji: updatedMap.romaji.trim() || null,
                en: updatedMap.en.trim() || null,
            });
            if (data.success) {
                addToast('Lyrics saved successfully!', 'success');
                onSaveSuccess();
            } else {
                addToast(data.message || 'Failed to save lyrics', 'error');
            }
        } catch (err) {
            addToast('Network error saving lyrics', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const activeLangLabel = LANG_TABS.find((t) => t.key === activeLang)?.label;

    const renderShiftBar = () => (
        <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-background-primary border border-border text-xs">
            <span className="font-bold text-text-muted uppercase tracking-wider mr-1">Shift:</span>
            <div className="flex flex-wrap items-center gap-1">
                {QUICK_SHIFTS.map((delta) => (
                    <button
                        key={delta}
                        type="button"
                        onClick={() => applyShift(delta)}
                        className="px-2 py-1 rounded-md bg-background-secondary border border-border text-text-secondary hover:text-accent-primary hover:border-accent-primary font-mono font-bold transition-colors"
                    >
                        {delta > 0 ? `+${delta}s` : `${delta}s`}
                    </button>
                ))}
            </div>

            <form onSubmit={handleCustomShiftSubmit} className="flex items-center gap-1.5 ml-auto">
                <input
                    type="number"
                    step="0.05"
                    value={customShift}
                    onChange={(e) => setCustomShift(e.target.value)}
                    placeholder="±sec"
                    className="w-20 bg-background-secondary border border-border rounded-md px-2 py-1 text-xs font-mono text-text-primary focus:border-accent-primary focus:outline-none"
                />
                <button
                    type="submit"
                    className="px-2.5 py-1 rounded-md bg-accent-primary/15 text-accent-primary hover:bg-accent-primary hover:text-background-primary font-bold transition-colors"
                >
                    Apply
                </button>
            </form>

            {phase === 1 && (
                <label className="flex items-center gap-1.5 text-text-secondary cursor-pointer select-none pl-1">
                    <input
                        type="checkbox"
                        checked={shiftAllLangs}
                        onChange={(e) => setShiftAllLangs(e.target.checked)}
                    />
                    All langs
                </label>
            )}
        </div>
    );

    return (
        <div className="fixed inset-0 z-[100] flex justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-background-secondary border border-border rounded-2xl w-full max-w-4xl max-h-[95vh] flex flex-col overflow-hidden shadow-2xl">
                {/* Header */}
                <div className="p-4 border-b border-border flex justify-between items-center bg-background-primary shrink-0">
                    <div>
                        <h2 className="text-xl font-black text-text-primary tracking-tight">Lyrics Studio</h2>
                        <p className="text-xs text-text-secondary mt-1 truncate max-w-[200px] sm:max-w-none">
                            Syncing: <span className="text-accent-primary font-bold">{songTitle}</span>
                        </p>
                    </div>
                    <button onClick={onCancel} className="text-text-muted hover:text-error transition-colors p-2 font-bold text-xl">
                        ✕
                    </button>
                </div>

                {/* PHASE 1 VIEW */}
                {phase === 1 && (
                    <div className="p-4 flex flex-col h-full overflow-hidden gap-3">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                            <div className="flex items-center gap-2">
                                {LANG_TABS.map((tab) => {
                                    const hasContent = Boolean(lyricsMap[tab.key]?.trim());
                                    return (
                                        <button
                                            key={tab.key}
                                            type="button"
                                            onClick={() => setActiveLang(tab.key)}
                                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all flex items-center gap-1.5 ${
                                                activeLang === tab.key
                                                    ? 'bg-accent-primary text-background-primary border-accent-primary'
                                                    : 'bg-background-primary text-text-secondary border-border hover:text-text-primary'
                                            }`}
                                        >
                                            {tab.label}
                                            {hasContent && <span className="w-1.5 h-1.5 rounded-full bg-current opacity-75" />}
                                        </button>
                                    );
                                })}
                            </div>

                            <button
                                type="button"
                                onClick={handleAutoGenerate}
                                disabled={isGenerating}
                                className="w-full sm:w-auto text-xs bg-accent-primary/10 border border-accent-primary/20 text-accent-primary px-4 py-2 rounded-lg hover:bg-accent-primary hover:text-white transition-all font-bold"
                            >
                                {isGenerating ? '⏳ Processing...' : '✨ Auto-Generate'}
                            </button>
                        </div>

                        {renderShiftBar()}

                        <textarea
                            value={rawText}
                            onChange={(e) => setRawText(e.target.value)}
                            placeholder={`Paste ${activeLangLabel} raw text or .lrc data here...`}
                            className="flex-1 w-full bg-background-primary border border-border rounded-xl p-4 text-sm text-text-primary focus:border-accent-primary focus:outline-none resize-none"
                        />

                        <div className="flex gap-3 shrink-0">
                            <button onClick={onCancel} className="flex-1 px-4 py-3 rounded-xl font-bold text-text-secondary bg-background-hover">
                                Cancel
                            </button>
                            <button
                                onClick={handleSave}
                                disabled={isSaving}
                                className="flex-1 px-4 py-3 rounded-xl font-bold bg-success text-background-primary disabled:opacity-50"
                            >
                                {isSaving ? 'Saving...' : 'Save All'}
                            </button>
                            <button
                                onClick={handleStartSync}
                                className="flex-[2] bg-accent-primary text-background-primary px-4 py-3 rounded-xl font-bold hover:scale-[1.02] transition-transform shadow-lg shadow-accent-primary/20"
                            >
                                Sync {activeLangLabel} ➔
                            </button>
                        </div>
                    </div>
                )}

                {/* PHASE 2 VIEW */}
                {phase === 2 && (
                    <div className="flex flex-col h-full overflow-hidden">
                        {/* Audio Controller */}
                        <div className="bg-background-primary p-3 sm:p-4 border-b border-border flex flex-col gap-2.5 shrink-0">
                            <div className="flex items-center gap-3">
                                <button
                                    onClick={togglePlay}
                                    className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-accent-primary text-background-primary flex items-center justify-center font-black hover:scale-105 shrink-0 transition-transform shadow-md shadow-accent-primary/20"
                                >
                                    {isPlaying ? '❚❚' : '▶'}
                                </button>
                                <audio
                                    ref={audioRef}
                                    src={getMediaUrl(audioUrl)}
                                    onPlay={() => setIsPlaying(true)}
                                    onPause={() => setIsPlaying(false)}
                                    className="w-full h-10 accent-accent-primary"
                                    controls
                                />
                            </div>
                            {renderShiftBar()}
                        </div>

                        {/* Lyrics List */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-background-primary/50 relative">
                            {syncLines.map((line, index) => {
                                const isActive = index === activeIndex;
                                const isStamped = line.time !== null;

                                return (
                                    <div
                                        key={index}
                                        ref={isActive ? activeLineRef : null}
                                        onClick={() => setActiveIndex(index)}
                                        className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-all duration-300 ${
                                            isActive
                                                ? 'bg-background-active border-l-4 border-accent-primary shadow-md'
                                                : 'hover:bg-background-hover border-l-4 border-transparent'
                                        }`}
                                    >
                                        <div className={`font-mono text-[10px] sm:text-xs w-16 sm:w-20 shrink-0 ${isStamped ? 'text-success font-bold' : 'text-text-muted'}`}>
                                            {isStamped ? formatLrcTime(line.time) : '[--:--.--]'}
                                        </div>
                                        <div className={`text-xs sm:text-sm font-medium ${isActive ? 'text-text-primary text-sm sm:text-base font-bold' : 'text-text-secondary'}`}>
                                            {line.text}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* MOBILE CONTROL DECK */}
                        <div className="md:hidden bg-background-primary border-t border-border p-3 flex flex-col gap-3 shrink-0">
                            <div className="flex justify-between items-center gap-2">
                                <button onClick={() => scrubAudio(-5)} className="flex-1 bg-background-secondary p-2 rounded-lg text-text-secondary font-bold text-xs border border-border">⏪ -5s</button>
                                <button onClick={() => moveIndex(-1)} className="flex-1 bg-background-secondary p-2 rounded-lg text-text-secondary font-bold text-xs border border-border">⬆ Prev</button>
                                <button onClick={() => moveIndex(1)} className="flex-1 bg-background-secondary p-2 rounded-lg text-text-secondary font-bold text-xs border border-border">⬇ Next</button>
                                <button onClick={() => scrubAudio(5)} className="flex-1 bg-background-secondary p-2 rounded-lg text-text-secondary font-bold text-xs border border-border">+5s ⏩</button>
                            </div>

                            <div className="flex gap-2">
                                <button
                                    onClick={stampTime}
                                    disabled={activeIndex >= syncLines.length}
                                    className={`flex-[2] py-3 rounded-xl font-black uppercase tracking-wider shadow-lg transition-colors ${
                                        activeIndex >= syncLines.length
                                            ? 'bg-background-active text-text-muted border border-border shadow-none'
                                            : 'bg-accent-primary text-background-primary shadow-accent-primary/20'
                                    }`}
                                >
                                    {activeIndex >= syncLines.length ? 'SYNC COMPLETE' : 'STAMP TIME'}
                                </button>
                                <button onClick={handleSave} disabled={isSaving} className="flex-1 bg-success text-background-primary py-3 rounded-xl font-bold">
                                    {isSaving ? '...' : 'Save'}
                                </button>
                            </div>
                        </div>

                        {/* DESKTOP FOOTER */}
                        <div className="hidden md:flex p-4 border-t border-border bg-background-secondary shrink-0 justify-between items-center">
                            <div className="text-xs text-text-muted flex gap-4">
                                <span className="flex items-center gap-1"><kbd className="bg-background-primary px-2 py-0.5 rounded border border-border font-mono text-text-primary font-bold shadow-sm">Space</kbd> Stamp</span>
                                <span className="flex items-center gap-1"><kbd className="bg-background-primary px-2 py-0.5 rounded border border-border font-mono text-text-primary font-bold shadow-sm">↑↓</kbd> Move</span>
                                <span className="flex items-center gap-1"><kbd className="bg-background-primary px-2 py-0.5 rounded border border-border font-mono text-text-primary font-bold shadow-sm">←→</kbd> Scrub 5s</span>
                            </div>

                            <div className="flex gap-4">
                                <button onClick={handleBackToEdit} className="px-6 py-2 rounded-xl font-bold text-text-secondary hover:bg-background-hover">
                                    Back
                                </button>
                                <button
                                    onClick={handleSave}
                                    disabled={isSaving}
                                    className="bg-success text-background-primary px-8 py-2 rounded-xl font-bold hover:bg-[#3bca6b] shadow-lg shadow-success/20 disabled:opacity-50 transition-colors"
                                >
                                    {isSaving ? 'Saving...' : 'Save Lyrics'}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default LyricsSyncer;