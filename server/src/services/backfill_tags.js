import 'dotenv/config';
import axios from 'axios';
import { eq, asc, notExists, sql } from 'drizzle-orm';
import { db, pool } from '../config/db.js';
import { tags, songs, artists, animes, songTags } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const BATCH_SIZE = 20;
const DELAY_MS = 4500;


const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const buildPrompt = (allowedTags, songBatch) => `
You are an expert anime music tagger.
For each song below, assign 4 to 7 tags ONLY from this allowed list:
[${allowedTags.join(', ')}]

Rules:
- Pick at most ONE tag from [high-energy, mid-tempo, slow-ballad].
- Assign each tag a weight between 0.5 and 1.0 (1.0 = defining trait, 0.5 = subtle trait).
- You MUST include every single song_id provided.

Return strictly valid JSON in this exact shape:
{
  "results": [
    {
      "song_id": 123,
      "tags": [{ "name": "j-rock", "weight": 1.0 }]
    }
  ]
}

Songs:
${JSON.stringify(songBatch, null, 2)}
`;

async function callGeminiWithRetry(prompt, retries = 3) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${API_KEY}`;
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const res = await axios.post(url, {
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    responseMimeType: 'application/json',
                    temperature: 0.1,
                },
            });
            return JSON.parse(res.data.candidates[0].content.parts[0].text);
        } catch (err) {
            const status = err.response?.status;
            const isRetryable = status === 429 || status >= 500 || err instanceof SyntaxError;

            if (isRetryable && attempt < retries) {
                const wait = attempt * 15000;
                logger.warn(
                    { status, err: err.message, attempt, retries, waitSec: wait / 1000 },
                    'Gemini error/truncated JSON, backing off'
                );
                await sleep(wait);
            } else {
                throw err;
            }
        }
    }
}

export async function backfillUntaggedSongs() {
    if (!API_KEY) throw new Error('Missing GEMINI_API_KEY in .env');
    const tagRows = await db
        .select({ id: tags.id, name: tags.name })
        .from(tags)
        .orderBy(asc(tags.id));

    if (!tagRows.length) throw new Error('tags table is empty');

    const tagNameToId = new Map(tagRows.map((r) => [r.name, r.id]));
    const allowedTags = tagRows.map((r) => r.name);

    let batchNum = 0;
    let totalTagged = 0;

    while (true) {
        const songBatch = await db
            .select({
                song_id: songs.id,
                title: songs.title,
                artist: artists.name,
                anime: animes.title,
                song_type: songs.songType,
            })
            .from(songs)
            .leftJoin(artists, eq(songs.artistId, artists.id))
            .leftJoin(animes, eq(songs.animeId, animes.id))
            .where(
                notExists(
                    db.select({ one: sql`1` }).from(songTags).where(eq(songTags.songId, songs.id))
                )
            )
            .orderBy(asc(songs.id))
            .limit(BATCH_SIZE);

        if (songBatch.length === 0) {
            logger.info({ totalTagged }, 'All songs are tagged');
            break;
        }

        batchNum++;
        const start = Date.now();
        const data = await callGeminiWithRetry(buildPrompt(allowedTags, songBatch));
        const items = Array.isArray(data) ? data : data.results || data.songs || [];

        const rowsToInsert = [];
        const taggedSongIds = new Set();

        for (const item of items) {
            const songId = Number(item.song_id ?? item.id);
            if (!songId || !Array.isArray(item.tags)) continue;

            for (const t of item.tags) {
                const name = typeof t === 'string' ? t : t.name;
                const rawWeight = typeof t === 'string' ? 1.0 : Number(t.weight);
                const tagId = tagNameToId.get(name);
                if (!tagId) continue;

                const weight = Math.min(1.0, Math.max(0.1, Number.isFinite(rawWeight) ? rawWeight : 0.8));
                rowsToInsert.push({ songId, tagId, weight });
                taggedSongIds.add(songId);
            }
        }

        if (rowsToInsert.length > 0) {
            await db
                .insert(songTags)
                .values(rowsToInsert)
                .onConflictDoUpdate({
                    target: [songTags.songId, songTags.tagId],
                    set: { weight: sql`EXCLUDED.weight` },
                });
        }

        const taggedSongs = taggedSongIds.size;
        totalTagged += taggedSongs;

        logger.info(
            {
                batchNum,
                model: GEMINI_MODEL,
                taggedSongs,
                batchSize: songBatch.length,
                insertedTags: rowsToInsert.length,
                durationMs: Date.now() - start,
            },
            'Backfill batch complete'
        );

        if (taggedSongs === 0) {
            logger.error({ batchNum }, 'Batch inserted 0 songs — stopping to avoid infinite loop');
            break;
        }

        await sleep(DELAY_MS);
    }

    return totalTagged;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
    backfillUntaggedSongs()
        .then(() => pool.end())
        .catch((err) => {
            logger.error({ err: err.response?.data || err.message }, 'Backfill failed');
            pool.end().finally(() => process.exit(1));
        });
}