#!/usr/bin/env node
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import { fileURLToPath } from 'url';
import { searchAnime } from './animethemes.mjs';
import { lookupLrclib } from './lrclib.mjs';
import {
    checkTools,
    findBestYouTubeCandidates,
    downloadAndNormalize,
} from './audio.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_LOCAL_URL = 'http://localhost:5000';
const DEFAULT_PROD_URL = 'https://yumetunes.duckdns.org/api';
const MIN_AUTO_SCORE = 45;

function printHelp() {
    console.log(`
YumeTunes Ingestion CLI

Usage:
  ./scripts/ingest.sh [options]

Options:
  --anime <query>    Start interactive mode with an initial anime search
  --batch <file>     Non-interactive batch ingest from a newline-separated file
  --dry-run          Search + LRCLIB + YouTube scoring only (no download/upload)
  --prod             Target production API (${process.env.INGEST_PROD_URL || DEFAULT_PROD_URL})
  --local            Target local API (${DEFAULT_LOCAL_URL})
  --url <url>        Target a custom API base URL
  --check            Verify binaries, .env config, and API auth, then exit
  --queue            Add your approved list on admin panel
  -v, --verbose      Print top YouTube candidates and scoring reasons
  -h, --help         Show this help message

Wrapper-only commands (via ./scripts/ingest.sh):
  --setup            Create scripts/.venv and install yt-dlp
  --update-ytdlp     Upgrade yt-dlp inside scripts/.venv
`.trim());
}

function loadDotEnv() {
    const envPath = path.join(REPO_ROOT, '.env');
    if (!fs.existsSync(envPath)) return false;
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const idx = line.indexOf('=');
        if (idx === -1) continue;
        const key = line.slice(0, idx).trim();
        let val = line.slice(idx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
        }
        if (!(key in process.env)) process.env[key] = val;
    }
    return true;
}

function parseArgs(argv) {
    const opts = {
        help: false,
        check: false,
        dryRun: false,
        verbose: false,
        batchFile: null,
        animeQuery: null,
        apiUrl: (process.env.INGEST_API_URL || DEFAULT_LOCAL_URL).replace(/\/+$/, ''),
    };

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '-h' || arg === '--help') opts.help = true;
        else if (arg === '--check') opts.check = true;
        else if (arg === '--dry-run') opts.dryRun = true;
        else if (arg === '-v' || arg === '--verbose') opts.verbose = true;
        else if (arg === '--prod') opts.apiUrl = (process.env.INGEST_PROD_URL || DEFAULT_PROD_URL).replace(/\/+$/, '');
        else if (arg === '--local') opts.apiUrl = DEFAULT_LOCAL_URL;
        else if (arg === '--batch') {
            opts.batchFile = argv[++i];
            if (!opts.batchFile) throw new Error('--batch requires a file path');
        } else if (arg === '--anime') {
            opts.animeQuery = argv[++i];
            if (!opts.animeQuery) throw new Error('--anime requires a search query');
        } else if (arg === '--url') {
            const u = argv[++i];
            if (!u) throw new Error('--url requires a URL');
            opts.apiUrl = u.replace(/\/+$/, '');
        } else if (arg === '--queue') {
            opts.queue = true;
        } else {
            throw new Error(`Unknown option: ${arg} (run with --help)`);
        }
    }
    return opts;
}

function fmtTime(sec) {
    if (!sec) return '?:??';
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
}

function fmtArtists(artists = []) {
    if (!artists.length) return 'Unknown Artist';
    return artists
        .map((a) => (a.asCharacter ? `${a.name} as ${a.asCharacter}` : a.name))
        .join(', ');
}

function parseSelection(answer, max) {
    const trimmed = answer.trim().toLowerCase();
    if (!trimmed || trimmed === 'q' || trimmed === 'skip') return [];
    if (trimmed === 'all' || trimmed === 'a') {
        return Array.from({ length: max }, (_, i) => i);
    }

    const indices = new Set();
    for (const part of trimmed.split(/[,\s]+/)) {
        if (part.includes('-')) {
            const [start, end] = part.split('-').map(Number);
            for (let n = start; n <= end; n++) {
                if (n >= 1 && n <= max) indices.add(n - 1);
            }
        } else {
            const n = Number(part);
            if (n >= 1 && n <= max) indices.add(n - 1);
        }
    }
    return [...indices].sort((a, b) => a - b);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pingApiAuth(apiUrl, apiKey) {
    const res = await fetch(`${apiUrl}/ingest/check`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-ingest-key': apiKey,
        },
        body: JSON.stringify({ items: [] }),
        signal: AbortSignal.timeout(8000),
    });

    if (res.status === 401 || res.status === 403) {
        throw new Error(`Auth rejected (${res.status}) — check INGEST_API_KEY matches the server`);
    }
    if (!res.ok) {
        throw new Error(`Unexpected HTTP ${res.status} from ${apiUrl}/ingest/check`);
    }
    return true;
}

async function runPreflight({ opts, apiKey, envLoaded, verboseOutput }) {
    let allOk = true;
    const nodeMajor = Number(process.versions.node.split('.')[0]);
    const nodeOk = nodeMajor >= 18;
    if (!nodeOk) allOk = false;

    const toolReport = await checkTools();
    if (!toolReport.ok) allOk = false;

    const keyOk = Boolean(apiKey);
    if (!keyOk) allOk = false;

    let apiOk = false;
    let apiErr = null;
    if (keyOk) {
        try {
            await pingApiAuth(opts.apiUrl, apiKey);
            apiOk = true;
        } catch (err) {
            apiErr = err.cause?.code === 'ECONNREFUSED'
                ? `Connection refused at ${opts.apiUrl} (is Docker running?)`
                : err.message;
            allOk = false;
        }
    }

    if (verboseOutput || !allOk) {
        console.log('Preflight Check:');
        console.log(`  [${nodeOk ? 'OK' : 'FAIL'}] node      v${process.versions.node}${nodeOk ? '' : ' (requires >= 18)'}`);
        for (const t of toolReport.tools) {
            if (t.ok) {
                console.log(`  [OK]   ${t.name.padEnd(9)} ${t.version} (${t.bin})`);
            } else {
                console.log(`  [FAIL] ${t.name.padEnd(9)} missing — ${t.hint}`);
            }
        }
        console.log(`  [${keyOk ? 'OK' : 'FAIL'}] env       INGEST_API_KEY ${keyOk ? 'loaded' : `missing (checked ${path.join(REPO_ROOT, '.env')})`}${envLoaded ? '' : ' [.env not found]'}`);
        if (keyOk) {
            console.log(`  [${apiOk ? 'OK' : 'FAIL'}] api       ${opts.apiUrl}${apiOk ? ' (authenticated)' : ` — ${apiErr}`}`);
        }
    }

    return { ok: allOk, ytdlpBin: toolReport.ytdlpBin };
}

async function checkExistingOnServer(apiUrl, apiKey, tracks) {
    if (tracks.length === 0) return new Set();

    const items = tracks.map((t) => ({
        key: t.key,
        animeAnimethemesId: t.anime.animethemesId,
        animeTitle: t.anime.title,
        animeTitleEnglish: t.anime.titleEnglish,
        songAnimethemesId: t.song.animethemesId,
        songTitle: t.song.title,
    }));

    const res = await fetch(`${apiUrl}/ingest/check`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-ingest-key': apiKey,
        },
        body: JSON.stringify({ items }),
    });

    if (!res.ok) {
        throw new Error(`/ingest/check failed (${res.status}): ${await res.text()}`);
    }

    const data = await res.json();
    return new Set(data.existingKeys || []);
}

async function uploadTrackToServer(apiUrl, apiKey, m4aPath, metadata) {
    const fileBuf = await fsp.readFile(m4aPath);
    const safeName = `${metadata.song.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'track'}.m4a`;

    const form = new FormData();
    form.append('audio_file', new Blob([fileBuf], { type: 'audio/mp4' }), safeName);
    form.append('metadata', JSON.stringify(metadata));

    const res = await fetch(`${apiUrl}/ingest/song`, {
        method: 'POST',
        headers: { 'x-ingest-key': apiKey },
        body: form,
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(`/ingest/song failed (${res.status}): ${body.message || 'Unknown error'}`);
    }
    return body;
}

async function processTrack({ track, ytdlpBin, opts, apiKey, rl, interactive }) {
    const artistLabel = fmtArtists(track.artists);
    const hasArtist = track.artists.length > 0;
    console.log(`\n▶ [${track.song.songType || '?'}] ${track.song.title} — ${artistLabel}`);

    // 1. LRCLIB lookup
    const lrc = await lookupLrclib(track.song, track.artists);
    console.log(
        `  LRCLIB: refDuration=${fmtTime(lrc.referenceDuration)}, syncedJa=${lrc.ja ? 'yes' : 'no'}${lrc.matchedTitle ? `, title="${lrc.matchedTitle}"` : ''}`
    );

    // 2. YouTube search + scoring
    const extraTitles = lrc.matchedTitle ? [lrc.matchedTitle] : [];
    const candidates = await findBestYouTubeCandidates(
        ytdlpBin,
        track.song,
        track.artists,
        lrc.referenceDuration,
        track.anime,
        extraTitles
    );
    const valid = candidates.filter((c) => !c.rejected);
    let chosen = valid[0];

    if (opts.verbose) {
        console.log('  Top YT candidates:');
        candidates.slice(0, 3).forEach((c, i) => {
            const tag = c.rejected ? 'REJECT' : `score=${c.score}`;
            console.log(`    ${i + 1}) [${tag}] ${c.title} (${fmtTime(c.duration)}) — ${c.channel}`);
            console.log(`       reasons: ${c.reasons.join(', ')}`);
        });
    }

    const isConfident = Boolean(
        chosen &&
        chosen.score >= MIN_AUTO_SCORE &&
        (chosen.exactTitle || (chosen.isTopic && chosen.artistMatch && chosen.durationDiff !== null && chosen.durationDiff <= 3))
    );

    if (!chosen) {
        if (!interactive) {
            console.log('  ✗ No valid YouTube candidates found. Skipping.');
            return { status: 'failed', reason: 'no_yt_candidates', track };
        }
        const manualUrl = (await rl.question('  No valid YT candidates. Paste a YouTube URL or Enter to skip: ')).trim();
        if (!/^https?:\/\//i.test(manualUrl)) return { status: 'skipped', track };
        chosen = {
            url: manualUrl, title: 'Manual URL', channel: 'Manual',
            duration: 0, score: 100, exactTitle: true, durationDiff: null, reasons: ['manual'],
        };
    } else if (!isConfident && interactive) {
        console.log('  Low confidence / needs review. Top candidates:');
        const preview = candidates.slice(0, 5);
        preview.forEach((c, i) => {
            console.log(
                `    ${i + 1}) [${c.score}] ${c.title} (${fmtTime(c.duration)}) — ${c.channel}`
            );
        });

        const choice = (await rl.question('  Pick 1-5, paste a YouTube URL, or Enter to skip: ')).trim();
        if (!choice) return { status: 'skipped', track };
        if (/^https?:\/\//i.test(choice)) {
            chosen = {
                url: choice, title: 'Manual URL', channel: 'Manual',
                duration: 0, score: 100, exactTitle: true, durationDiff: null, reasons: ['manual'],
            };
        } else {
            const idx = Number(choice) - 1;
            if (idx >= 0 && idx < preview.length) chosen = preview[idx];
            else return { status: 'skipped', track };
        }
    }

    const reviewReasons = [];
    if (!chosen.exactTitle) reviewReasons.push('non_exact_title');
    if (chosen.score < MIN_AUTO_SCORE) reviewReasons.push(`low_score(${chosen.score})`);
    if (chosen.durationDiff !== null && chosen.durationDiff >= 25) {
        reviewReasons.push(`duration_off_${chosen.durationDiff}s`);
    }
    if (!hasArtist && !chosen.animeMatch) reviewReasons.push('no_anime_match_without_artist');

    const flags = {
        needsReview: reviewReasons.length > 0,
        reviewReasons,
        unknownArtist: !hasArtist,
        missingLyrics: !lrc.ja,
    };

    const reviewTag = flags.needsReview ? ' [NEEDS REVIEW]' : '';
    console.log(
        `  YT match [score=${chosen.score}]${reviewTag}: ${chosen.title} (${fmtTime(chosen.duration)}) — ${chosen.channel}`
    );
    console.log(`  URL: ${chosen.url}`);

    if (opts.dryRun) {
        console.log('  [dry-run] Skipping download and upload.');
        return { status: 'dry_run', track, chosen, flags };
    }

    // 3. Download + two-pass loudnorm in isolated temp dir
    const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yumetunes-ingest-'));
    try {
        console.log('  Downloading & normalizing (two-pass -14 LUFS -> 128k .m4a)...');
        const audio = await downloadAndNormalize(ytdlpBin, chosen.url, workDir);
        console.log(
            `  Encoded: ${fmtTime(audio.durationSeconds)} (${audio.twoPassUsed ? '2-pass' : '1-pass'} loudnorm)`
        );

        // 4. Upload to server
        const metadata = {
            anime: track.anime,
            song: {
                ...track.song,
                durationSeconds: audio.durationSeconds,
                sourceUrl: chosen.url,
            },
            artists: track.artists,
            lyrics: {
                ja: lrc.ja,
                lrclibAttempted: lrc.lrclibAttempted,
            },
        };

        const result = await uploadTrackToServer(opts.apiUrl, apiKey, audio.filePath, metadata);
        if (result.skipped) {
            console.log(`  ↷ Server skipped (already exists as songId=${result.songId})`);
            return { status: 'skipped', track };
        }
        console.log(`  ✓ Uploaded! songId=${result.songId}, file=${result.filePath}`);
        return { status: 'ingested', songId: result.songId, track, chosen, flags };
    } finally {
        await fsp.rm(workDir, { recursive: true, force: true });
    }
}

async function runBatch(batchFile, ctx) {
    if (!fs.existsSync(batchFile)) {
        throw new Error(`Batch file not found: ${batchFile}`);
    }

    const raw = await fsp.readFile(batchFile, 'utf8');
    const queries = raw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));

    const seenKeys = new Set();
    const report = {
        needs_review: [],
        unknown_artist: [],
        missing_lyrics: [],
        failed: [],
    };
    let ingested = 0;

    for (const q of queries) {
        console.log(`\n=== Searching: "${q}" ===`);
        const animes = await searchAnime(q, 5);
        if (animes.length === 0) {
            console.log('  No AnimeThemes results.');
            report.failed.push({ query: q, reason: 'anime_not_found' });
            continue;
        }

        const anime = animes[0];
        console.log(`  Matched: ${anime.title} (${anime.releaseYear || '?'}, ${anime.format || '?'}) — ${anime.tracks.length} tracks`);

        const uniqueTracks = anime.tracks.filter((t) => {
            if (seenKeys.has(t.key)) return false;
            seenKeys.add(t.key);
            return true;
        });

        const existingKeys = await checkExistingOnServer(ctx.opts.apiUrl, ctx.apiKey, uniqueTracks);
        const missing = uniqueTracks.filter((t) => !existingKeys.has(t.key));
        console.log(`  Server check: ${existingKeys.size} existing, ${missing.length} new`);

        for (const track of missing) {
            try {
                const res = await processTrack({ ...ctx, track, interactive: false });
                if (res.status === 'ingested' || res.status === 'dry_run') {
                    if (res.status === 'ingested') ingested++;
                    const entry = {
                        songId: res.songId ?? null,
                        anime: track.anime.title,
                        songType: track.song.songType,
                        track: track.song.title,
                        matchedTitle: res.chosen.title,
                        matchedChannel: res.chosen.channel,
                        score: res.chosen.score,
                        url: res.chosen.url,
                    };
                    if (res.flags.needsReview) {
                        report.needs_review.push({ ...entry, reasons: res.flags.reviewReasons });
                    }
                    if (res.flags.unknownArtist) {
                        report.unknown_artist.push(entry);
                    }
                    if (res.flags.missingLyrics) {
                        report.missing_lyrics.push({
                            songId: entry.songId,
                            anime: entry.anime,
                            songType: entry.songType,
                            track: entry.track,
                        });
                    }
                } else if (res.status === 'failed') {
                    report.failed.push({ query: q, anime: track.anime.title, track: track.song.title, reason: res.reason });
                }
            } catch (err) {
                console.error(`  ✗ Error on "${track.song.title}": ${err.message}`);
                report.failed.push({ query: q, anime: track.anime.title, track: track.song.title, reason: err.message });
            }
        }

        if (!ctx.opts.dryRun) {
            const delayMs = 2000 + Math.floor(Math.random() * 2000);
            await sleep(delayMs);
        }
    }

    const totalFlagged =
        report.needs_review.length +
        report.unknown_artist.length +
        report.missing_lyrics.length +
        report.failed.length;

    console.log(
        `\nBatch complete: ${ingested} ingested | ${report.needs_review.length} needs review | ${report.unknown_artist.length} unknown artist | ${report.missing_lyrics.length} missing lyrics | ${report.failed.length} failed.`
    );

    if (totalFlagged > 0) {
        const logPath = path.join(REPO_ROOT, 'scripts/ingest/ingest-review.json');
        const payload = {
            generatedAt: new Date().toISOString(),
            dryRun: ctx.opts.dryRun,
            summary: {
                ingested,
                needs_review: report.needs_review.length,
                unknown_artist: report.unknown_artist.length,
                missing_lyrics: report.missing_lyrics.length,
                failed: report.failed.length,
            },
            ...report,
        };
        await fsp.writeFile(logPath, JSON.stringify(payload, null, 2));
        console.log(`Review report saved to ${logPath}`);
    }
}

async function runInteractive(ctx) {
    const rl = readline.createInterface({ input, output });
    const seenKeys = new Set();

    try {
        let initialQuery = ctx.opts.animeQuery;

        while (true) {
            const query = initialQuery || (await rl.question('\nSearch anime (or "q" to quit): ')).trim();
            initialQuery = null;
            if (!query || query.toLowerCase() === 'q') break;

            const animes = await searchAnime(query, 10);
            if (animes.length === 0) {
                console.log('No results on AnimeThemes.');
                continue;
            }

            console.log('\nMatching seasons/entries:');
            animes.forEach((a, i) => {
                const eng = a.titleEnglish && a.titleEnglish !== a.title ? ` (${a.titleEnglish})` : '';
                console.log(
                    `  ${i + 1}) ${a.title}${eng} [${a.format || '?'}, ${a.releaseYear || '?'}] — ${a.tracks.length} tracks`
                );
            });

            const animePick = await rl.question('\nSelect anime (e.g. 1, 1-3, all, or Enter to search again): ');
            const animeIndices = parseSelection(animePick, animes.length);
            if (animeIndices.length === 0) continue;

            const selectedTracks = [];
            for (const idx of animeIndices) {
                for (const t of animes[idx].tracks) {
                    if (!seenKeys.has(t.key)) selectedTracks.push(t);
                }
            }

            if (selectedTracks.length === 0) {
                console.log('No tracks found for that selection.');
                continue;
            }

            const existingKeys = await checkExistingOnServer(ctx.opts.apiUrl, ctx.apiKey, selectedTracks);

            console.log('\nTracks:');
            selectedTracks.forEach((t, i) => {
                const status = existingKeys.has(t.key) ? '[EXISTS]' : '[NEW]   ';
                const artistNames = fmtArtists(t.artists);
                console.log(
                    `  ${i + 1}) ${status} [${t.song.songType || '?'}] ${t.song.title} — ${artistNames} (${t.anime.title})`
                );
            });

            const trackPick = await rl.question('\nSelect tracks to ingest (e.g. 1,2 or "all" for all [NEW], Enter to skip): ');
            let trackIndices;
            if (trackPick.trim().toLowerCase() === 'all' || trackPick.trim().toLowerCase() === 'a') {
                trackIndices = selectedTracks
                    .map((t, i) => (existingKeys.has(t.key) ? -1 : i))
                    .filter((i) => i !== -1);
            } else {
                trackIndices = parseSelection(trackPick, selectedTracks.length).filter(
                    (i) => !existingKeys.has(selectedTracks[i].key)
                );
            }

            if (trackIndices.length === 0) {
                console.log('Nothing new selected.');
                continue;
            }

            for (const idx of trackIndices) {
                const track = selectedTracks[idx];
                seenKeys.add(track.key);
                try {
                    await processTrack({ ...ctx, track, rl, interactive: true });
                } catch (err) {
                    console.error(`  ✗ Error ingesting "${track.song.title}": ${err.message}`);
                }
            }
        }
    } finally {
        rl.close();
    }
}

async function runQueueWorker(ctx) {
    const res = await fetch(`${ctx.opts.apiUrl}/ingest/queue/approved`, {
        headers: { 'x-ingest-key': ctx.apiKey },
    });
    if (!res.ok) throw new Error(`Failed to fetch approved queue (${res.status})`);
    const { data: items = [] } = await res.json();

    if (items.length === 0) {
        console.log('No approved tracks in queue.');
        return;
    }

    console.log(`Found ${items.length} approved track(s) in queue.`);
    let completed = 0;
    let failed = 0;

    for (const item of items) {
        const title = item.songPayload?.title || `queue#${item.id}`;
        console.log(`\n▶ [queue #${item.id}] ${title} — ${item.animePayload?.title || ''}`);
        console.log(`  URL: ${item.youtubeUrl}`);

        if (ctx.opts.dryRun) {
            console.log('  [dry-run] Skipping download & upload.');
            continue;
        }

        const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yumetunes-queue-'));
        try {
            console.log('  Downloading & normalizing...');
            const audio = await downloadAndNormalize(ctx.ytdlpBin, item.youtubeUrl, workDir);
            const metadata = {
                anime: item.animePayload,
                song: {
                    ...item.songPayload,
                    durationSeconds: audio.durationSeconds,
                    sourceUrl: item.youtubeUrl,
                },
                artists: item.artistsPayload || [],
                lyrics: {
                    ja: item.lrclibJa || null,
                    lrclibAttempted: Boolean(item.lrclibAttempted),
                },
            };

            const uploaded = await uploadTrackToServer(ctx.opts.apiUrl, ctx.apiKey, audio.filePath, metadata);
            await fetch(`${ctx.opts.apiUrl}/ingest/queue/${item.id}/complete`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'x-ingest-key': ctx.apiKey,
                },
                body: JSON.stringify({ songId: uploaded.songId || null }),
            });

            console.log(`  ✓ Completed! songId=${uploaded.songId}`);
            completed++;
        } catch (err) {
            console.error(`  ✗ Failed queue #${item.id} ("${title}"): ${err.message}`);
            failed++;
        } finally {
            await fsp.rm(workDir, { recursive: true, force: true });
        }

        await sleep(2000 + Math.floor(Math.random() * 2000));
    }

    console.log(`\nQueue run complete: ${completed} completed, ${failed} failed.`);
}


async function main() {
    const envLoaded = loadDotEnv();
    const opts = parseArgs(process.argv.slice(2));

    if (opts.help) {
        printHelp();
        return;
    }

    const apiKey = process.env.INGEST_API_KEY;
    const preflight = await runPreflight({
        opts,
        apiKey,
        envLoaded,
        verboseOutput: opts.check,
    });

    if (opts.check) {
        process.exit(preflight.ok ? 0 : 1);
    }

    if (!preflight.ok) {
        process.exit(1);
    }

    console.log(`Target API: ${opts.apiUrl}${opts.dryRun ? ' (DRY RUN)' : ''}`);

    const ctx = { ytdlpBin: preflight.ytdlpBin, opts, apiKey };

    if (opts.queue) {
        await runQueueWorker(ctx);
    } else if (opts.batchFile) {
        await runBatch(opts.batchFile, ctx);
    } else {
        await runInteractive(ctx);
    }
}

main().catch((err) => {
    console.error(`Fatal: ${err.message}`);
    process.exit(1);
});