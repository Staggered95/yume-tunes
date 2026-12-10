import { spawn } from 'child_process';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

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

const FAN_UPLOAD_PENALTY_RX =
    /\b(lyrics?|romaji|kanji|eng(?:lish)?\s*sub|sub\s*esp|sub\s*indo|color\s*coded|mad)\b|歌詞|和訳/i;


const TITLE_BOILERPLATE = new Set([
    'official', 'audio', 'video', 'mv', 'pv', 'full', 'ver', 'version', 'cv',
    'feat', 'ft', 'op', 'ed', 'opening', 'ending', 'theme', 'ost', 'insert',
    'song', 'character', 'tv', 'anime', 'hd', 'hq', 'topic', 'music', 'single',
    'album', 'size', 'edit', 'with', 'lyrics', 'lyric', 'romaji', 'kanji',
]);

function evaluateTitleMatch(rawTitle, song, artists, anime) {
    const titleTargets = [song.title, song.titleNative]
        .filter(Boolean)
        .map(normalizeText)
        .filter(Boolean);

    if (titleTargets.length === 0) {
        return { delta: 0, exact: false, reason: null };
    }

    const allowedTokens = new Set(TITLE_BOILERPLATE);
    const contextStrings = [
        ...artists.flatMap((a) => [a?.name, a?.nameNative, a?.asCharacter]),
        anime?.title,
        anime?.titleEnglish,
    ].filter(Boolean);

    for (const s of contextStrings) {
        for (const tok of normalizeText(s).split(' ')) {
            if (tok) allowedTokens.add(tok);
        }
    }

    // Split YT title into phrase segments (e.g. "Re:Zero ED6 - Wishing (Full)" -> ["Re:Zero ED6", "Wishing", "Full"])
    const segments = rawTitle
        .split(/[-–—|\/\(\)\[\]【】「」『』]+/)
        .map(normalizeText)
        .filter(Boolean);

    // 1. Exact segment match (best case: e.g. "Wishing" or "「Wishing」/ レム(CV:水瀬いのり)")
    for (const seg of segments) {
        if (titleTargets.includes(seg)) {
            return { delta: 30, exact: true, reason: 'exact title match (+30)' };
        }
    }

    // 2. Segment matches once artist/anime/boilerplate words are stripped (e.g. "Inori Minase Wishing Full")
    for (const seg of segments) {
        for (const target of titleTargets) {
            if (!seg.includes(target)) continue;
            const targetWords = new Set(target.split(' '));
            const leftover = seg
                .split(' ')
                .filter((w) => w && !targetWords.has(w) && !allowedTokens.has(w) && !/^(op|ed|in)?\d+$/.test(w));

            if (leftover.length === 0) {
                return { delta: 25, exact: true, reason: 'clean title match (+25)' };
            }
            // Extra unexplained words inside the same phrase (e.g. "Well Wishing Word" -> ["well", "word"])
            return {
                delta: -30,
                exact: false,
                reason: `title mismatch extra words: ${leftover.join(', ')} (-30)`,
            };
        }
    }

    return { delta: -20, exact: false, reason: 'no title match (-20)' };
}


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
    const localVenv = path.join(REPO_ROOT, 'scripts/.venv/bin/yt-dlp');
    if (fs.existsSync(localVenv)) return localVenv;
    return 'yt-dlp';
}

export async function checkTools() {
    const ytdlp = resolveYtDlpBin();
    const checks = [
        {
            name: 'yt-dlp',
            bin: ytdlp,
            args: ['--version'],
            hint: 'Run ./scripts/ingest.sh --setup (or sudo pacman -S yt-dlp)',
        },
        {
            name: 'ffmpeg',
            bin: 'ffmpeg',
            args: ['-version'],
            hint: 'Install with: sudo pacman -S ffmpeg',
        },
        {
            name: 'ffprobe',
            bin: 'ffprobe',
            args: ['-version'],
            hint: 'Install with: sudo pacman -S ffmpeg',
        },
    ];

    const results = [];
    for (const tool of checks) {
        try {
            const { stdout } = await execCmd(tool.bin, tool.args);
            const versionLine = stdout.split('\n')[0]?.trim() || 'ok';
            results.push({ ...tool, ok: true, version: versionLine });
        } catch (err) {
            results.push({ ...tool, ok: false, error: err.message });
        }
    }

    return {
        ok: results.every((r) => r.ok),
        ytdlpBin: ytdlp,
        tools: results,
    };
}

export async function verifyBinaries() {
    const report = await checkTools();
    if (!report.ok) {
        const missing = report.tools
            .filter((t) => !t.ok)
            .map((t) => `  - ${t.name}: missing (${t.hint})`)
            .join('\n');
        throw new Error(`Required binaries not found:\n${missing}`);
    }
    return report.ytdlpBin;
}

function normalizeText(str = '') {
    return str.toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ').trim();
}

export function scoreCandidate(item, song, artists, referenceDuration, anime = null) {
    const title = item.title || '';
    const channel = item.channel || item.uploader || '';
    const duration = Number(item.duration) || 0;
    const reasons = [];

    if (item.live_status === 'is_live' || item.live_status === 'is_upcoming') {
        return { score: -999, rejected: true, isTopic: false, exactTitle: false, reasons: ['live/upcoming'] };
    }

    if (duration < 110 || duration > 480) {
        return { score: -999, rejected: true, isTopic: false, exactTitle: false, reasons: [`duration ${duration}s out of range`] };
    }

    for (const rx of REJECT_PATTERNS) {
        if (rx.test(title)) {
            return { score: -999, rejected: true, isTopic: false, exactTitle: false, reasons: [`matched reject pattern ${rx}`] };
        }
    }

    let score = 0;
    const isTopic = /\s-\sTopic$/i.test(channel);

    // YouTube Music auto-generated official audio channels ("Artist - Topic")
    if (isTopic) {
        score += 45;
        reasons.push('Topic channel (+45)');
    } else if (/official|vevo|records|music/i.test(channel)) {
        score += 15;
        reasons.push('official channel (+15)');
    }

    // Penalize fan lyric/sub re-uploads so official audio wins
    if (!isTopic && FAN_UPLOAD_PENALTY_RX.test(title)) {
        score -= 25;
        reasons.push('fan lyrics/sub upload (-25)');
    }

    // Artist or character match in channel or title
    const normChannel = normalizeText(channel);
    const normTitle = normalizeText(title);
    const artistTokens = artists
        .flatMap((a) => [a?.name, a?.nameNative, a?.asCharacter])
        .filter(Boolean)
        .map(normalizeText);
    if (artistTokens.some((tok) => tok && (normChannel.includes(tok) || normTitle.includes(tok)))) {
        score += 20;
        reasons.push('artist/character match (+20)');
    }

    // Phrase-aware song title match
    const titleEval = evaluateTitleMatch(title, song, artists, anime);
    score += titleEval.delta;
    if (titleEval.reason) reasons.push(titleEval.reason);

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

    return { score, rejected: false, isTopic, exactTitle: titleEval.exact, reasons };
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

export async function findBestYouTubeCandidates(ytdlpBin, song, artists, referenceDuration, anime = null) {
    const primary = artists[0];
    const querySet = new Set();

    const shortAnime = (anime?.titleEnglish || anime?.title || '').split(/[:\-–—]/)[0].trim();
    const isShortTitle = normalizeText(song.title).split(' ').length <= 1;

    // Character song or short 1-word title: anchor with character / anime first
    if (primary?.asCharacter) {
        querySet.add(`${primary.asCharacter} ${primary.name} ${song.title}`.trim());
    }
    if (isShortTitle && shortAnime) {
        querySet.add(`${shortAnime} ${song.title} ${primary?.name || ''}`.trim());
    }

    const romajiQuery = `${primary?.name || ''} ${song.title}`.trim();
    if (romajiQuery) querySet.add(romajiQuery);

    const nativeQuery = `${primary?.nameNative || primary?.name || ''} ${song.titleNative || song.title}`.trim();
    if (nativeQuery) querySet.add(nativeQuery);

    const topicQuery = `${primary?.asCharacter || primary?.name || ''} ${song.title} Topic`.trim();
    if (topicQuery) querySet.add(topicQuery);

    const queries = [...querySet];
    const seenIds = new Set();
    const candidates = [];

    for (const q of queries) {
        const raw = await runYtSearch(ytdlpBin, q, 8);
        for (const item of raw) {
            if (!item.id || seenIds.has(item.id)) continue;
            seenIds.add(item.id);
            const evaluation = scoreCandidate(item, song, artists, referenceDuration, anime);
            candidates.push({ ...item, ...evaluation });
        }

        // Only stop early if we locked onto an official Topic track with an exact title match
        const bestSoFar = candidates
            .filter((c) => !c.rejected)
            .sort((a, b) => b.score - a.score)[0];
        if (bestSoFar && bestSoFar.isTopic && bestSoFar.exactTitle && bestSoFar.score >= 95) break;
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