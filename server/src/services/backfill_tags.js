import 'dotenv/config';
import axios from 'axios';
import { pool, query } from '../config/db.js'

const API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const BATCH_SIZE = 20;
const DELAY_MS = 4500;

if (!API_KEY) {
  console.error('❌ Missing GEMINI_API_KEY in .env');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const buildPrompt = (allowedTags, songs) => `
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
${JSON.stringify(songs, null, 2)}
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
      if ((status === 429 || status >= 500) && attempt < retries) {
        const wait = attempt * 15000;
        console.warn(`⚠️ HTTP ${status}. Backing off ${wait / 1000}s (attempt ${attempt}/${retries})...`);
        await sleep(wait);
      } else {
        throw err;
      }
    }
  }
}

export async function backfillUntaggedSongs() {
  const { rows: tagRows } = await query(`SELECT id, name FROM tags ORDER BY id`);
  if (!tagRows.length) throw new Error('tags table is empty');

  const tagNameToId = new Map(tagRows.map((r) => [r.name, r.id]));
  const allowedTags = tagRows.map((r) => r.name);

  let batchNum = 0;
  let totalTagged = 0;

  while (true) {
    const { rows: songs } = await query(
      `
      SELECT s.id AS song_id, s.title, a.name AS artist, an.title AS anime, s.song_type
      FROM songs s
      LEFT JOIN artists a ON s.artist_id = a.id
      LEFT JOIN animes an ON s.anime_id = an.id
      WHERE NOT EXISTS (SELECT 1 FROM song_tags st WHERE st.song_id = s.id)
      ORDER BY s.id
      LIMIT $1
      `,
      [BATCH_SIZE]
    );

    if (songs.length === 0) {
      console.log(`✅ All songs are tagged! (Tagged this run: ${totalTagged})`);
      break;
    }

    batchNum++;
    const start = Date.now();
    const data = await callGeminiWithRetry(buildPrompt(allowedTags, songs));
    const items = Array.isArray(data) ? data : data.results || data.songs || [];

    const client = await pool.connect();
    let insertedRows = 0;
    let taggedSongs = 0;

    try {
      await client.query('BEGIN');
      for (const item of items) {
        const songId = Number(item.song_id ?? item.id);
        if (!songId || !Array.isArray(item.tags)) continue;

        let validForSong = 0;
        for (const t of item.tags) {
          const name = typeof t === 'string' ? t : t.name;
          const rawWeight = typeof t === 'string' ? 1.0 : Number(t.weight);
          const tagId = tagNameToId.get(name);
          if (!tagId) continue;

          const weight = Math.min(1.0, Math.max(0.1, Number.isFinite(rawWeight) ? rawWeight : 0.8));
          await client.query(
            `
            INSERT INTO song_tags (song_id, tag_id, weight)
            VALUES ($1, $2, $3)
            ON CONFLICT (song_id, tag_id) DO UPDATE SET weight = EXCLUDED.weight
            `,
            [songId, tagId, weight]
          );
          insertedRows++;
          validForSong++;
        }
        if (validForSong > 0) taggedSongs++;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    totalTagged += taggedSongs;
    console.log(
      `Batch #${batchNum} [${GEMINI_MODEL}] | ${taggedSongs}/${songs.length} songs (${insertedRows} tags) | ${Date.now() - start}ms`
    );

    if (taggedSongs === 0) {
      console.error('❌ Batch inserted 0 songs—stopping to avoid infinite loop.');
      break;
    }

    await sleep(DELAY_MS);
  }

  return totalTagged;
}

// Run directly via CLI: node backfill_tags.js
if (process.argv[1] === new URL(import.meta.url).pathname) {
  backfillUntaggedSongs()
    .then(() => pool.end())
    .catch((err) => {
      console.error('❌ Backfill failed:', err.response?.data || err.message);
      pool.end().finally(() => process.exit(1));
    });
}