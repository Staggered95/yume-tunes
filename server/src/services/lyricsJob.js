import path from 'path';
import { fileURLToPath } from 'url';
import { and, asc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { db } from '../config/db.js';
import { animes, artists, songLyrics, songs } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const MAX_FETCH_ATTEMPTS = 3;
const LRCLIB_BATCH_LIMIT = 25;
const TRANSLATE_BATCH_LIMIT = 15;
const LRCLIB_SEARCH = 'https://lrclib.net/api/search';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- LRCLIB lookup ---

async function queryLrclib(trackName, artistName) {
    const params = new URLSearchParams({ track_name: trackName });
    if (artistName) params.set('artist_name', artistName);

    const res = await fetch(`${LRCLIB_SEARCH}?${params.toString()}`, {
        headers: { 'User-Agent': 'YumeTunes-LyricsCron/1.0 (https://yumetunes.duckdns.org)' },
    });

    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
}

function pickBestSyncedLrc(results, targetDuration) {
    const synced = results.filter((r) => !r.instrumental && r.syncedLyrics?.trim());
    if (synced.length === 0) return null;

    if (targetDuration) {
        const closeMatch = synced
            .map((r) => ({ r, diff: Math.abs((Number(r.duration) || 0) - targetDuration) }))
            .filter((x) => x.diff <= 15)
            .sort((a, b) => a.diff - b.diff)[0];
        if (closeMatch) return closeMatch.r.syncedLyrics.trim();
    }

    const fullLength = synced.find((r) => Number(r.duration) >= 115 && Number(r.duration) <= 450);
    return (fullLength || synced[0]).syncedLyrics.trim();
}

async function fetchSyncedFromLrclib(song) {
    const attempts = [
        [song.title, song.artistName],
        song.titleNative ? [song.titleNative, song.artistNameNative || song.artistName] : null,
        [song.title, null],
    ].filter(Boolean);

    for (const [trackName, artistName] of attempts) {
        const results = await queryLrclib(trackName, artistName);
        const lrc = pickBestSyncedLrc(results, song.durationSeconds);
        if (lrc) return lrc;
    }
    return null;
}

// --- LRC parser & rebuilder (preserves timestamps 100% in JS) ---

function parseLrc(rawLrc) {
    const rawLines = rawLrc.replace(/\r\n/g, '\n').split('\n');
    const parsedLines = [];
    const uniqueIndex = new Map();
    const uniqueTexts = [];

    const tsRegex = /^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)\s*(.*)$/;

    for (const line of rawLines) {
        const match = line.match(tsRegex);
        if (!match) {
            // Keep metadata headers like [ar:...] or blank lines verbatim
            parsedLines.push({ type: 'raw', content: line });
            continue;
        }

        const prefix = match[1];
        const text = match[2].trim();

        if (!text) {
            parsedLines.push({ type: 'raw', content: prefix });
            continue;
        }

        let idx = uniqueIndex.get(text);
        if (idx === undefined) {
            idx = uniqueTexts.length;
            uniqueIndex.set(text, idx);
            uniqueTexts.push(text);
        }

        parsedLines.push({ type: 'lyric', prefix, idx });
    }

    return { parsedLines, uniqueTexts };
}

function rebuildLrc(parsedLines, translatedUnique) {
    return parsedLines
        .map((entry) => {
            if (entry.type === 'raw') return entry.content;
            const text = (translatedUnique[entry.idx] ?? '').trim();
            return text ? `${entry.prefix} ${text}` : entry.prefix;
        })
        .join('\n');
}

// --- Translation providers (Gemini primary -> Groq fallback) ---

function buildTranslationPrompt(songTitle, artistName, uniqueTexts) {
    return [
        `You are translating anime song lyrics for "${songTitle}" by "${artistName || 'Unknown'}".`,
        `Input is a JSON array of ${uniqueTexts.length} lyric lines.`,
        'Return a JSON object with two arrays: "romaji" and "en".',
        'Rules:',
        `1. Both "romaji" and "en" MUST have the exact length ${uniqueTexts.length}, matching input order 1-to-1.`,
        '2. "romaji": Natural Hepburn romanization for Japanese lines (spaced by words, readable for singing). Keep existing English words as-is.',
        '3. "en": Natural, faithful English translation. Keep already-English lines as-is.',
        '4. Do NOT merge, split, skip, or add lines. Do NOT include timestamps.',
        '',
        'Input lines:',
        JSON.stringify(uniqueTexts),
    ].join('\n');
}

function parseAndValidateTranslation(rawText, expectedLength) {
    if (!rawText) {
        throw new Error('Model returned empty response');
    }

    const parsed = JSON.parse(rawText);
    if (
        !Array.isArray(parsed.romaji) ||
        !Array.isArray(parsed.en) ||
        parsed.romaji.length !== expectedLength ||
        parsed.en.length !== expectedLength
    ) {
        throw new Error(
            `Line count mismatch (expected ${expectedLength}, got romaji=${parsed.romaji?.length}, en=${parsed.en?.length})`
        );
    }

    return parsed;
}

async function fetchWithRetry(url, options, maxAttempts = 3) {
    let res;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        res = await fetch(url, options);
        if (res.ok || (res.status !== 429 && res.status !== 503) || attempt === maxAttempts) {
            return res;
        }
        await sleep(2500 * attempt);
    }
    return res;
}

async function translateLinesWithGemini(songTitle, artistName, uniqueTexts) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured');
    }

    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const prompt = buildTranslationPrompt(songTitle, artistName, uniqueTexts);

    const res = await fetchWithRetry(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
                temperature: 0.2,
                responseMimeType: 'application/json',
                responseSchema: {
                    type: 'OBJECT',
                    properties: {
                        romaji: { type: 'ARRAY', items: { type: 'STRING' } },
                        en: { type: 'ARRAY', items: { type: 'STRING' } },
                    },
                    required: ['romaji', 'en'],
                },
            },
        }),
    });

    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const data = await res.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return parseAndValidateTranslation(rawText, uniqueTexts.length);
}

async function translateLinesWithGroq(songTitle, artistName, uniqueTexts) {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
        throw new Error('GROQ_API_KEY is not configured');
    }

    const model = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
    const prompt = buildTranslationPrompt(songTitle, artistName, uniqueTexts);

    const res = await fetchWithRetry(
        'https://api.groq.com/openai/v1/chat/completions',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                temperature: 0.2,
                reasoning_effort: 'low',
                max_completion_tokens: 8192,
                messages: [{ role: 'user', content: prompt }],
                response_format: {
                    type: 'json_schema',
                    json_schema: {
                        name: 'lyrics_translation',
                        strict: true,
                        schema: {
                            type: 'object',
                            properties: {
                                romaji: { type: 'array', items: { type: 'string' } },
                                en: { type: 'array', items: { type: 'string' } },
                            },
                            required: ['romaji', 'en'],
                            additionalProperties: false,
                        },
                    },
                },
            }),
        },
        2
    );

    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Groq HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const data = await res.json();
    const rawText = data.choices?.[0]?.message?.content;
    return parseAndValidateTranslation(rawText, uniqueTexts.length);
}

async function translateLines(songTitle, artistName, uniqueTexts) {
    try {
        const result = await translateLinesWithGemini(songTitle, artistName, uniqueTexts);
        return { ...result, provider: 'gemini' };
    } catch (geminiErr) {
        if (!process.env.GROQ_API_KEY) {
            throw geminiErr;
        }
        logger.warn(
            { songTitle, err: geminiErr.message },
            'Gemini translation failed; falling back to Groq'
        );
        const result = await translateLinesWithGroq(songTitle, artistName, uniqueTexts);
        return { ...result, provider: 'groq' };
    }
}

// --- Pipeline passes ---

export async function retryMissingLrclib() {
    const rows = await db
        .select({
            songId: songLyrics.songId,
            fetchAttempts: songLyrics.fetchAttempts,
            title: songs.title,
            titleNative: songs.titleNative,
            durationSeconds: songs.durationSeconds,
            artistName: artists.name,
            artistNameNative: artists.nameNative,
        })
        .from(songLyrics)
        .innerJoin(songs, eq(songLyrics.songId, songs.id))
        .leftJoin(artists, eq(songs.artistId, artists.id))
        .where(
            and(
                eq(songLyrics.status, 'pending_fetch'),
                lt(songLyrics.fetchAttempts, MAX_FETCH_ATTEMPTS)
            )
        )
        .orderBy(asc(songLyrics.songId))
        .limit(LRCLIB_BATCH_LIMIT);

    let fetched = 0;
    let newlyNotFound = 0;

    for (const row of rows) {
        try {
            const lrc = await fetchSyncedFromLrclib(row);
            const nextAttempts = (row.fetchAttempts || 0) + 1;

            if (lrc) {
                await db
                    .update(songLyrics)
                    .set({
                        ja: lrc,
                        status: 'fetched_ja',
                        fetchAttempts: nextAttempts,
                    })
                    .where(eq(songLyrics.songId, row.songId));
                fetched++;
            } else {
                const exhausted = nextAttempts >= MAX_FETCH_ATTEMPTS;
                await db
                    .update(songLyrics)
                    .set({
                        status: exhausted ? 'not_found' : 'pending_fetch',
                        fetchAttempts: nextAttempts,
                    })
                    .where(eq(songLyrics.songId, row.songId));
                if (exhausted) newlyNotFound++;
            }
        } catch (err) {
            logger.warn({ err, songId: row.songId, title: row.title }, 'LRCLIB retry request failed');
        }

        await sleep(300);
    }

    return { checked: rows.length, fetched, newlyNotFound };
}

export async function translateFetchedLyrics() {
    const rows = await db
        .select({
            songId: songLyrics.songId,
            ja: songLyrics.ja,
            title: songs.title,
            artistName: artists.name,
        })
        .from(songLyrics)
        .innerJoin(songs, eq(songLyrics.songId, songs.id))
        .leftJoin(artists, eq(songs.artistId, artists.id))
        .where(
            and(
                eq(songLyrics.status, 'fetched_ja'),
                isNotNull(songLyrics.ja)
            )
        )
        .orderBy(asc(songLyrics.songId))
        .limit(TRANSLATE_BATCH_LIMIT);

    let translated = 0;
    let failed = 0;

    for (const row of rows) {
        try {
            const { parsedLines, uniqueTexts } = parseLrc(row.ja);
            if (uniqueTexts.length === 0) {
                logger.warn({ songId: row.songId, title: row.title }, 'Synced LRC had no lyric lines');
                failed++;
                continue;
            }

            const { romaji, en, provider } = await translateLines(
                row.title,
                row.artistName,
                uniqueTexts
            );

            const romajiLrc = rebuildLrc(parsedLines, romaji);
            const enLrc = rebuildLrc(parsedLines, en);

            await db
                .update(songLyrics)
                .set({
                    romaji: romajiLrc,
                    en: enLrc,
                    status: 'completed',
                })
                .where(eq(songLyrics.songId, row.songId));

            translated++;
            logger.info(
                { songId: row.songId, title: row.title, uniqueLines: uniqueTexts.length, provider },
                'Translated song lyrics'
            );
        } catch (err) {
            failed++;
            logger.error({ err, songId: row.songId, title: row.title }, 'Failed to translate lyrics');
        }

        await sleep(1500);
    }

    return { attempted: rows.length, translated, failed };
}

export async function getNotFoundLyricsCount() {
    const [row] = await db
        .select({ count: sql`count(*)::int` })
        .from(songLyrics)
        .where(eq(songLyrics.status, 'not_found'));
    return row?.count || 0;
}

export async function runLyricsPipeline() {
    const lrclib = await retryMissingLrclib();
    const translation = await translateFetchedLyrics();
    const totalNotFound = await getNotFoundLyricsCount();

    return {
        ...lrclib,
        ...translation,
        totalNotFound,
    };
}

// Allow standalone CLI execution: node src/services/lyricsJob.js
const isDirectRun =
    process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    runLyricsPipeline()
        .then((stats) => {
            logger.info(stats, 'Manual lyrics pipeline run completed');
            process.exit(0);
        })
        .catch((err) => {
            logger.error({ err }, 'Manual lyrics pipeline run failed');
            process.exit(1);
        });
}