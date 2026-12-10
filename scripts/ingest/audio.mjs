import { spawn } from 'child_process';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';

const REJECT_PATTERNS = [
    /\b(cover|covered by|fandub|amv|reaction|mashup)\b/i,
    /\b(piano|guitar|violin|drum|bass|acoustic|orchestral|synth|midi)\b/i,
    /\b(8-?bit|music box|lullaby|karaoke|instrumental|off[\s-]?vocal)\b/i,
    /\b(nightcore|slowed|reverb|sped up|pitched|remix|lo-?fi)\b/i,
    /\b(tv[\s-]?size|tv[\s-]?ver|short[\s-]?ver|op[\s-]?size|ed[\s-]?size)\b/i,
    /\b(1\s?hour|10\s?hour|loop|full album|medley|live\b|concert)\b/i,
    /\b(english[\s-]?ver|eng[\s-]?ver|english cover|spanish|russian|indonesian)\b/i,
    /弾いてみた|歌ってみた|ピアノ|カラオケ|オフボーカル/,
];

function execCmd(bin, args) {
    return new Promise((resolve, reject) => {
        const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';

        proc.stdout.on('data', (d) => { stdout += d.toString(); });
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', reject);
        proc.on('close', (code) => {
            if (code === 0) resolve({ stdout, stderr });
            else reject(new Error(`${bin} exited with ${code}: ${stderr.slice(-400)}`));
        });
    });
}

export function resolveYtDlpBin() {
    if (process.env.YTDLP_BIN) return process.env.YTDLP_BIN;
    const localVenv = path.resolve(process.cwd(), 'scripts/.venv/bin/yt-dlp');
    if (fs.existsSync(localVenv)) return localVenv;
    return 'yt-dlp';
}

export async function verifyBinaries() {
    const ytdlp = resolveYtDlpBin();
    await execCmd(ytdlp, ['--version']);
    await execCmd('ffmpeg', ['-version']);
    await execCmd('ffprobe', ['-version']);
    return ytdlp;
}

function normalizeText(str = '') {
    return str.toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ').trim();
}

export function scoreCandidate(item, song, artists, referenceDuration) {
    const title = item.title || '';
    const channel = item.channel || item.uploader || '';
    const duration = Number(item.duration) || 0;
    const reasons = [];

    if (item.live_status === 'is_live' || item.live_status === 'is_upcoming') {
        return { score: -999, rejected: true, reasons: ['live/upcoming'] };
    }

    if (duration < 110 || duration > 480) {
        return { score: -999, rejected: true, reasons: [`duration ${duration}s out of range`] };
    }

    for (const rx of REJECT_PATTERNS) {
        if (rx.test(title)) {
            return { score: -999, rejected: true, reasons: [`matched reject pattern ${rx}`] };
        }
    }

    let score = 0;

    // YouTube Music auto-generated official audio channels ("Artist - Topic")
    if (/\s-\sTopic$/i.test(channel)) {
        score += 45;
        reasons.push('Topic channel (+45)');
    } else if (/official|vevo|records|music/i.test(channel)) {
        score += 15;
        reasons.push('official channel (+15)');
    }

    // Artist name match in channel or title
    const primary = artists[0];
    const normChannel = normalizeText(channel);
    const normTitle = normalizeText(title);
    const artistTokens = [primary?.name, primary?.nameNative].filter(Boolean).map(normalizeText);
    if (artistTokens.some((tok) => tok && (normChannel.includes(tok) || normTitle.includes(tok)))) {
        score += 20;
        reasons.push('artist match (+20)');
    }

    // Song title match
    const titleTokens = [song.title, song.titleNative].filter(Boolean).map(normalizeText);
    if (titleTokens.some((tok) => tok && normTitle.includes(tok))) {
        score += 20;
        reasons.push('title match (+20)');
    }

    // Duration alignment against LRCLIB reference
    if (referenceDuration) {
        const diff = Math.abs(duration - referenceDuration);
        if (diff <= 3) {
            score += 35;
            reasons.push(`duration ±${diff}s (+35)`);
        } else if (diff <= 8) {
            score += 20;
            reasons.push(`duration ±${diff}s (+20)`);
        } else if (diff <= 15) {
            score += 5;
            reasons.push(`duration ±${diff}s (+5)`);
        } else if (diff >= 25) {
            score -= 35;
            reasons.push(`duration off by ${diff}s (-35)`);
        }
    } else if (duration >= 180 && duration <= 330) {
        score += 10;
        reasons.push('typical full-song length (+10)');
    }

    return { score, rejected: false, reasons };
}

async function runYtSearch(ytdlpBin, query, limit = 8) {
    const { stdout } = await execCmd(ytdlpBin, [
        '--flat-playlist',
        '--dump-json',
        '--no-warnings',
        `ytsearch${limit}:${query}`,
    ]);

    return stdout
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => {
            try {
                const obj = JSON.parse(line);
                return {
                    id: obj.id,
                    title: obj.title,
                    channel: obj.channel || obj.uploader || '',
                    duration: obj.duration ? Math.round(Number(obj.duration)) : 0,
                    live_status: obj.live_status,
                    url: `https://www.youtube.com/watch?v=${obj.id}`,
                };
            } catch {
                return null;
            }
        })
        .filter(Boolean);
}

export async function findBestYouTubeCandidates(ytdlpBin, song, artists, referenceDuration) {
    const primary = artists[0];
    const queries = [
        `${primary?.name || ''} ${song.title}`.trim(),
    ];

    if (song.titleNative && song.titleNative !== song.title) {
        queries.push(`${primary?.nameNative || primary?.name || ''} ${song.titleNative}`.trim());
    }

    const seenIds = new Set();
    const candidates = [];

    for (let i = 0; i < queries.length; i++) {
        const raw = await runYtSearch(ytdlpBin, queries[i], 8);
        for (const item of raw) {
            if (!item.id || seenIds.has(item.id)) continue;
            seenIds.add(item.id);
            const evaluation = scoreCandidate(item, song, artists, referenceDuration);
            candidates.push({ ...item, ...evaluation });
        }

        // Skip secondary Japanese query if we already have a high-confidence match
        const bestSoFar = candidates.filter((c) => !c.rejected).sort((a, b) => b.score - a.score)[0];
        if (bestSoFar && bestSoFar.score >= 75) break;
    }

    return candidates.sort((a, b) => b.score - a.score);
}

function parseLoudnormStats(stderr) {
    const matches = stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
    if (!matches?.length) return null;
    try {
        const stats = JSON.parse(matches[matches.length - 1]);
        if (stats.input_i === '-inf' || Number.isNaN(Number(stats.input_i))) return null;
        return stats;
    } catch {
        return null;
    }
}

export async function downloadAndNormalize(ytdlpBin, videoUrl, workDir) {
    const rawTemplate = path.join(workDir, 'raw.%(ext)s');
    await execCmd(ytdlpBin, [
        '-f', 'bestaudio/best',
        '--no-playlist',
        '--no-warnings',
        '-o', rawTemplate,
        videoUrl,
    ]);

    const files = await fsp.readdir(workDir);
    const rawFile = files.find((f) => f.startsWith('raw.'));
    if (!rawFile) throw new Error('yt-dlp did not produce an output audio file');

    const rawPath = path.join(workDir, rawFile);
    const outPath = path.join(workDir, 'normalized.m4a');

    // Pass 1: measure loudness stats
    const pass1 = await execCmd('ffmpeg', [
        '-hide_banner',
        '-i', rawPath,
        '-vn',
        '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json',
        '-f', 'null',
        '-',
    ]);

    const stats = parseLoudnormStats(pass1.stderr);
    const loudnormFilter = stats
        ? `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true:print_format=summary`
        : 'loudnorm=I=-14:TP=-1.5:LRA=11';

    // Pass 2: normalize and encode to 128 kbps AAC (.m4a) with faststart
    await execCmd('ffmpeg', [
        '-y',
        '-hide_banner',
        '-i', rawPath,
        '-vn',
        '-af', loudnormFilter,
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        outPath,
    ]);

    // Exact duration of the encoded file
    const { stdout: durOut } = await execCmd('ffprobe', [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        outPath,
    ]);

    return {
        filePath: outPath,
        durationSeconds: Math.round(parseFloat(durOut.trim())),
        twoPassUsed: Boolean(stats),
    };
}