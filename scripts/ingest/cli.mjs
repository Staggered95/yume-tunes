#!/usr/bin/env node
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import { searchAnime } from './animethemes.mjs';
import { lookupLrclib } from './lrclib.mjs';
import {
    verifyBinaries,
    findBestYouTubeCandidates,
    downloadAndNormalize,
} from './audio.mjs';

const MIN_AUTO_SCORE = 35;

function loadDotEnv() {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return;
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
}

function parseArgs(argv) {
    const opts = {
        dryRun: false,
        batchFile: null,
        animeQuery: null,
        apiUrl: process.env.INGEST_API_URL || 'http://localhost:5000',
    };

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--dry-run') opts.dryRun = true;
        else if (arg === '--batch') opts.batchFile = argv[++i];
        else if (arg === '--anime') opts.animeQuery = argv[++i];
        else if (arg === '--url') opts.apiUrl = argv[++i].replace(/\/+$/, '');
    }
    return opts;
}

function fmtTime(sec) {
    if (!sec) return '?:??';
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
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
    const artistLabel = track.artists.map((a) => a.name).join(', ') || 'Unknown Artist';
    console.log(`\n▶ [${track.song.songType || '?'}] ${track.song.title} — ${artistLabel}`);

    // 1. LRCLIB lookup
    const lrc = await lookupLrclib(track.song, track.artists);
    console.log(
        `  LRCLIB: refDuration=${fmtTime(lrc.referenceDuration)}, syncedJa=${lrc.ja ? 'yes' : 'no'}`
    );

    // 2. YouTube search + scoring
    const candidates = await findBestYouTubeCandidates(
        ytdlpBin,
        track.song,
        track.artists,
        lrc.referenceDuration
    );
    const valid = candidates.filter((c) => !c.rejected);
    let chosen = valid[0];

    if (!chosen || chosen.score < MIN_AUTO_SCORE) {
        if (!interactive) {
            console.log(`  ✗ No confident YouTube match (best score: ${chosen?.score ?? 'none'}). Skipping.`);
            return { status: 'failed', reason: 'no_yt_match', track };
        }

        console.log('  Low confidence / no auto-match. Top candidates:');
        const preview = candidates.slice(0, 5);
        preview.forEach((c, i) => {
            console.log(
                `    ${i + 1}) [${c.score}] ${c.title} (${fmtTime(c.duration)}) — ${c.channel}`
            );
        });

        const choice = (await rl.question('  Pick 1-5, paste a YouTube URL, or Enter to skip: ')).trim();
        if (!choice) return { status: 'skipped', track };
        if (/^https?:\/\//i.test(choice)) {
            chosen = { url: choice, title: 'Manual URL', duration: 0, score: 100, reasons: ['manual'] };
        } else {
            const idx = Number(choice) - 1;
            if (idx >= 0 && idx < preview.length) chosen = preview[idx];
            else return { status: 'skipped', track };
        }
    }

    console.log(
        `  YT match [score=${chosen.score}]: ${chosen.title} (${fmtTime(chosen.duration)}) — ${chosen.channel}`
    );
    console.log(`  URL: ${chosen.url}`);

    if (opts.dryRun) {
        console.log('  [dry-run] Skipping download and upload.');
        return { status: 'dry_run', track };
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
        return { status: 'ingested', songId: result.songId, track };
    } finally {
        await fsp.rm(workDir, { recursive: true, force: true });
    }
}

async function runBatch(batchFile, ctx) {
    const raw = await fsp.readFile(batchFile, 'utf8');
    const queries = raw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));

    const seenKeys = new Set();
    const failures = [];
    let ingested = 0;

    for (const q of queries) {
        console.log(`\n=== Searching: "${q}" ===`);
        const animes = await searchAnime(q, 5);
        if (animes.length === 0) {
            console.log('  No AnimeThemes results.');
            failures.push({ query: q, reason: 'anime_not_found' });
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
                if (res.status === 'ingested') ingested++;
                else if (res.status === 'failed') failures.push({ query: q, track: track.song.title, reason: res.reason });
            } catch (err) {
                console.error(`  ✗ Error on "${track.song.title}": ${err.message}`);
                failures.push({ query: q, track: track.song.title, reason: err.message });
            }
        }
    }

    console.log(`\nBatch complete: ${ingested} ingested, ${failures.length} failed.`);
    if (failures.length > 0) {
        const logPath = path.resolve(process.cwd(), 'scripts/ingest/failed-ingest.json');
        await fsp.writeFile(logPath, JSON.stringify(failures, null, 2));
        console.log(`Failures saved to ${logPath}`);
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
                const artistNames = t.artists.map((a) => a.name).join(', ') || 'Unknown';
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

async function main() {
    loadDotEnv();
    const opts = parseArgs(process.argv.slice(2));
    const apiKey = process.env.INGEST_API_KEY;

    if (!apiKey) {
        console.error('Missing INGEST_API_KEY in environment or .env');
        process.exit(1);
    }

    const ytdlpBin = await verifyBinaries();
    console.log(`Target API: ${opts.apiUrl}${opts.dryRun ? ' (DRY RUN)' : ''}`);

    const ctx = { ytdlpBin, opts, apiKey };
    if (opts.batchFile) {
        await runBatch(opts.batchFile, ctx);
    } else {
        await runInteractive(ctx);
    }
}

main().catch((err) => {
    console.error(`Fatal: ${err.message}`);
    process.exit(1);
});