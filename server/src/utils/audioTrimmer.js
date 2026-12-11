import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);

/**
 * Shift all [mm:ss.xx] or [mm:ss.xxx] LRC timestamps by `deltaSeconds`.
 * Negative delta shifts timestamps earlier (used when trimming from the start).
 */
export function shiftLrcTimestamps(lrcText, deltaSeconds) {
    if (!lrcText || !deltaSeconds) return lrcText;

    return lrcText.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, (_, minStr, secStr, fracStr = '00') => {
        const fracDiv = fracStr.length === 3 ? 1000 : 100;
        const totalSec = parseInt(minStr, 10) * 60 + parseInt(secStr, 10) + parseInt(fracStr, 10) / fracDiv;
        const shifted = Math.max(0, totalSec + deltaSeconds);

        const mins = Math.floor(shifted / 60);
        const secs = Math.floor(shifted % 60);
        const cs = Math.round((shifted - Math.floor(shifted)) * 100);

        const carrySec = cs === 100 ? 1 : 0;
        const finalCs = cs === 100 ? 0 : cs;
        const finalSec = (secs + carrySec) % 60;
        const finalMin = mins + Math.floor((secs + carrySec) / 60);

        return `[${String(finalMin).padStart(2, '0')}:${String(finalSec).padStart(2, '0')}.${String(finalCs).padStart(2, '0')}]`;
    });
}

export async function probeDurationSeconds(filePath) {
    const { stdout } = await execFileAsync('ffprobe', [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        filePath,
    ]);
    const parsed = parseFloat(stdout.trim());
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

/**
 * Trims an audio file in-place using a temp file + atomic rename.
 */
export async function trimAudioFile({ filePath, start = 0, end, fadeIn = false, fadeOut = false }) {
    const duration = end - start;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || duration < 1) {
        throw new Error('Invalid trim range: selection must be at least 1 second');
    }

    const dir = path.dirname(filePath);
    const ext = path.extname(filePath) || '.mp3';
    const base = path.basename(filePath, ext);
    const tempPath = path.join(dir, `${base}.trim_${Date.now()}${ext}`);

    const filters = [];
    if (fadeIn) {
        filters.push(`afade=t=in:st=0:d=${Math.min(0.5, duration / 4).toFixed(2)}`);
    }
    if (fadeOut) {
        const fadeDur = Math.min(0.5, duration / 4);
        const fadeStart = Math.max(0, duration - fadeDur);
        filters.push(`afade=t=out:st=${fadeStart.toFixed(2)}:d=${fadeDur.toFixed(2)}`);
    }

    const args = [
        '-y',
        '-ss', start.toFixed(3),
        '-t', duration.toFixed(3),
        '-i', filePath,
    ];

    if (filters.length > 0) {
        args.push('-af', filters.join(','));
    }

    // Re-encode cleanly so cuts are sample-accurate (no MP3 frame-boundary drift)
    if (ext.toLowerCase() === '.mp3') {
        args.push('-c:a', 'libmp3lame', '-q:a', '2');
    } else if (ext.toLowerCase() === '.opus' || ext.toLowerCase() === '.ogg') {
        args.push('-c:a', 'libopus', '-b:a', '160k');
    } else if (ext.toLowerCase() === '.m4a' || ext.toLowerCase() === '.aac') {
        args.push('-c:a', 'aac', '-b:a', '192k');
    }

    args.push(tempPath);

    try {
        await execFileAsync('ffmpeg', args, { timeout: 60000 });
        await fs.rename(tempPath, filePath);
        const newDuration = await probeDurationSeconds(filePath);
        return { durationSeconds: newDuration ?? Math.round(duration) };
    } catch (err) {
        await fs.unlink(tempPath).catch(() => {});
        throw err;
    }
}