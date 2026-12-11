import React, { useEffect, useRef, useState, useCallback } from 'react';
import api from '../api/axios';
import { useToast } from '../context/ToastContext';

const formatTime = (sec) => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00.0';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const tenths = Math.floor((sec % 1) * 10);
    return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
};

const AudioTrimmerModal = ({ songId, audioUrl, songTitle, onTrimSuccess, onClose }) => {
    const { addToast } = useToast();

    const canvasRef = useRef(null);
    const audioRef = useRef(null);
    const draggingRef = useRef(null); // 'start' | 'end' | null
    const peaksRef = useRef([]);
    const decodedBufferRef = useRef(null);

    const [loadingWave, setLoadingWave] = useState(true);
    const [duration, setDuration] = useState(0);
    const [start, setStart] = useState(0);
    const [end, setEnd] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);

    const [fadeIn, setFadeIn] = useState(false);
    const [fadeOut, setFadeOut] = useState(false);
    const [shiftLyrics, setShiftLyrics] = useState(false);
    const [isApplying, setIsApplying] = useState(false);

    // Cache-bust URL so re-opening after a trim loads the fresh audio
    const [playbackUrl] = useState(() => `${audioUrl}${audioUrl.includes('?') ? '&' : '?'}t=${Date.now()}`);

    // Decode audio into waveform peaks
    useEffect(() => {
        let cancelled = false;
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

        (async () => {
            try {
                setLoadingWave(true);
                const res = await fetch(playbackUrl);
                const arrayBuffer = await res.arrayBuffer();
                const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
                if (cancelled) return;

                decodedBufferRef.current = audioBuffer;
                const channelData = audioBuffer.getChannelData(0);
                const bars = 240;
                const blockSize = Math.floor(channelData.length / bars);
                const peaks = [];

                for (let i = 0; i < bars; i++) {
                    let max = 0;
                    const offset = i * blockSize;
                    for (let j = 0; j < blockSize; j += 8) {
                        const val = Math.abs(channelData[offset + j] || 0);
                        if (val > max) max = val;
                    }
                    peaks.push(max);
                }

                peaksRef.current = peaks;
                setDuration(audioBuffer.duration);
                setStart(0);
                setEnd(audioBuffer.duration);
            } catch (err) {
                console.error('Waveform decode failed:', err);
                addToast('Failed to load audio waveform', 'error');
            } finally {
                if (!cancelled) setLoadingWave(false);
            }
        })();

        return () => {
            cancelled = true;
            audioCtx.close().catch(() => {});
        };
    }, [playbackUrl, addToast]);

    // Draw waveform + selection + playhead
    const drawWaveform = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas || !duration) return;

        const ctx = canvas.getContext('2d');
        const { width, height } = canvas;
        const peaks = peaksRef.current;

        ctx.clearRect(0, 0, width, height);

        const startX = (start / duration) * width;
        const endX = (end / duration) * width;
        const playX = (currentTime / duration) * width;

        // Selected region background
        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.fillRect(startX, 0, endX - startX, height);

        // Bars
        const barWidth = width / peaks.length;
        for (let i = 0; i < peaks.length; i++) {
            const x = i * barWidth;
            const barH = Math.max(3, peaks[i] * (height * 0.85));
            const y = (height - barH) / 2;
            const inRange = x >= startX && x <= endX;

            ctx.fillStyle = inRange ? '#38bdf8' : 'rgba(148, 163, 184, 0.25)';
            ctx.fillRect(x, y, Math.max(1, barWidth - 1), barH);
        }

        // Start & End handles
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(startX - 2, 0, 4, height);

        ctx.fillStyle = '#ef4444';
        ctx.fillRect(endX - 2, 0, 4, height);

        // Playhead
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(playX - 1, 0, 2, height);
    }, [duration, start, end, currentTime]);

    useEffect(() => {
        drawWaveform();
    }, [drawWaveform]);

    // Keep playback inside [start, end]
    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;

        const onTimeUpdate = () => {
            setCurrentTime(audio.currentTime);
            if (end > 0 && audio.currentTime >= end) {
                audio.pause();
                audio.currentTime = start;
                setIsPlaying(false);
            }
        };
        const onEnded = () => setIsPlaying(false);

        audio.addEventListener('timeupdate', onTimeUpdate);
        audio.addEventListener('ended', onEnded);
        return () => {
            audio.removeEventListener('timeupdate', onTimeUpdate);
            audio.removeEventListener('ended', onEnded);
        };
    }, [start, end]);

    const getTimeFromPointer = (e) => {
        const rect = canvasRef.current.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        return ratio * duration;
    };

    const handlePointerDown = (e) => {
        if (!duration) return;
        const t = getTimeFromPointer(e);
        const tolerance = duration * 0.02;

        if (Math.abs(t - start) <= tolerance) {
            draggingRef.current = 'start';
        } else if (Math.abs(t - end) <= tolerance) {
            draggingRef.current = 'end';
        } else {
            // Click to seek
            if (audioRef.current) {
                audioRef.current.currentTime = t;
                setCurrentTime(t);
            }
        }
    };

    const handlePointerMove = (e) => {
        if (!draggingRef.current || !duration) return;
        const t = getTimeFromPointer(e);
        if (draggingRef.current === 'start') {
            setStart(Math.min(t, end - 1));
        } else if (draggingRef.current === 'end') {
            setEnd(Math.max(t, start + 1));
        }
    };

    const handlePointerUp = () => {
        draggingRef.current = null;
    };

    const togglePlay = () => {
        const audio = audioRef.current;
        if (!audio) return;

        if (isPlaying) {
            audio.pause();
            setIsPlaying(false);
        } else {
            if (audio.currentTime < start || audio.currentTime >= end - 0.1) {
                audio.currentTime = start;
            }
            audio.play();
            setIsPlaying(true);
        }
    };

    const previewLast5s = () => {
        const audio = audioRef.current;
        if (!audio) return;
        audio.currentTime = Math.max(start, end - 5);
        audio.play();
        setIsPlaying(true);
    };

    const autoDetectSilence = () => {
        const buf = decodedBufferRef.current;
        if (!buf) return;

        const data = buf.getChannelData(0);
        const sampleRate = buf.sampleRate;
        const threshold = 0.006; // ~ -44 dB

        let firstIdx = 0;
        for (let i = 0; i < data.length; i += 64) {
            if (Math.abs(data[i]) > threshold) {
                firstIdx = i;
                break;
            }
        }

        let lastIdx = data.length - 1;
        for (let i = data.length - 1; i >= 0; i -= 64) {
            if (Math.abs(data[i]) > threshold) {
                lastIdx = i;
                break;
            }
        }

        const detectedStart = Math.max(0, firstIdx / sampleRate - 0.15);
        const detectedEnd = Math.min(buf.duration, lastIdx / sampleRate + 0.25);

        if (detectedEnd - detectedStart >= 1) {
            setStart(detectedStart);
            setEnd(detectedEnd);
            addToast(`Trimmed silence: ${formatTime(detectedStart)} → ${formatTime(detectedEnd)}`, 'success');
        }
    };

    const handleApply = async () => {
        if (end - start < 1) {
            return addToast('Selection must be at least 1 second', 'error');
        }
        setIsApplying(true);
        try {
            if (audioRef.current) audioRef.current.pause();
            setIsPlaying(false);

            const { data } = await api.post(`/admin/songs/${songId}/trim`, {
                start: Number(start.toFixed(3)),
                end: Number(end.toFixed(3)),
                fadeIn,
                fadeOut,
                shiftLyrics,
            });

            if (data.success) {
                addToast(`Trimmed! New duration: ${data.duration_seconds}s`, 'success');
                onTrimSuccess(data.duration_seconds);
                onClose();
            } else {
                addToast(data.message || 'Trim failed', 'error');
            }
        } catch (err) {
            console.error('Trim error:', err);
            addToast(err.response?.data?.message || 'Error trimming audio', 'error');
        } finally {
            setIsApplying(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-background-secondary border border-border rounded-2xl w-full max-w-3xl p-6 shadow-2xl space-y-5">
                <div className="flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-bold text-text-primary">Trim Audio</h3>
                        <p className="text-xs text-text-muted truncate max-w-md">{songTitle}</p>
                    </div>
                    <button onClick={onClose} className="text-text-muted hover:text-text-primary text-lg font-bold">✕</button>
                </div>

                <audio ref={audioRef} src={playbackUrl} preload="auto" />

                {/* Waveform Canvas */}
                <div className="bg-background-primary border border-border rounded-xl p-3">
                    {loadingWave ? (
                        <div className="h-32 flex items-center justify-center text-sm text-text-muted animate-pulse">
                            Decoding audio waveform...
                        </div>
                    ) : (
                        <canvas
                            ref={canvasRef}
                            width={720}
                            height={128}
                            onMouseDown={handlePointerDown}
                            onMouseMove={handlePointerMove}
                            onMouseUp={handlePointerUp}
                            onMouseLeave={handlePointerUp}
                            className="w-full h-32 cursor-pointer select-none"
                        />
                    )}
                    <div className="flex justify-between text-xs text-text-muted mt-2 font-mono">
                        <span className="text-green-400">Start: {formatTime(start)}</span>
                        <span>Playhead: {formatTime(currentTime)}</span>
                        <span>Selected: {formatTime(end - start)}</span>
                        <span className="text-red-400">End: {formatTime(end)}</span>
                    </div>
                </div>

                {/* Playback & Utility Controls */}
                <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={togglePlay} disabled={loadingWave} className="px-4 py-2 rounded-lg bg-accent-primary text-background-primary text-xs font-bold hover:opacity-90 disabled:opacity-40">
                        {isPlaying ? 'Pause' : 'Play Selection'}
                    </button>
                    <button type="button" onClick={previewLast5s} disabled={loadingWave} className="px-3 py-2 rounded-lg bg-background-primary border border-border text-text-primary text-xs font-medium hover:bg-background-hover disabled:opacity-40">
                        Preview Last 5s
                    </button>
                    <button type="button" onClick={() => setStart(Math.min(currentTime, end - 1))} disabled={loadingWave} className="px-3 py-2 rounded-lg bg-background-primary border border-border text-text-primary text-xs font-medium hover:bg-background-hover disabled:opacity-40">
                        Set Start Here
                    </button>
                    <button type="button" onClick={() => setEnd(Math.max(currentTime, start + 1))} disabled={loadingWave} className="px-3 py-2 rounded-lg bg-background-primary border border-border text-text-primary text-xs font-medium hover:bg-background-hover disabled:opacity-40">
                        Set End Here
                    </button>
                    <button type="button" onClick={autoDetectSilence} disabled={loadingWave} className="ml-auto px-3 py-2 rounded-lg bg-accent-primary/15 text-accent-primary text-xs font-bold hover:bg-accent-primary hover:text-background-primary transition-colors disabled:opacity-40">
                        Auto-Detect Silence
                    </button>
                </div>

                {/* Options */}
                <div className="flex flex-wrap gap-5 pt-2 border-t border-border text-xs text-text-secondary">
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={fadeIn} onChange={(e) => setFadeIn(e.target.checked)} />
                        0.5s Fade In
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={fadeOut} onChange={(e) => setFadeOut(e.target.checked)} />
                        0.5s Fade Out
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={shiftLyrics} onChange={(e) => setShiftLyrics(e.target.checked)} />
                        Shift synced lyrics timestamps by -{start.toFixed(1)}s
                    </label>
                </div>

                {/* Footer Actions */}
                <div className="flex justify-end gap-3 pt-2">
                    <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-text-muted hover:text-text-primary">
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleApply}
                        disabled={loadingWave || isApplying}
                        className="px-6 py-2 rounded-full bg-accent-primary text-background-primary text-sm font-bold disabled:opacity-40"
                    >
                        {isApplying ? 'Trimming...' : 'Apply Trim'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default AudioTrimmerModal;