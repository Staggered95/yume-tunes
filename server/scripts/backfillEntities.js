import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { eq, isNull, asc } from 'drizzle-orm';
import { v2 as cloudinary } from 'cloudinary';
import { db } from '../src/config/db.js';
import { animes, artists } from '../src/models/schema.js';

const GRAPHQL_ENDPOINT = 'https://graphql.animethemes.moe/';
const USER_AGENT = 'YumeTunes-Backfill/1.0 (https://yumetunes.duckdns.org)';
const DELAY_MS = 600;

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const ONLY = args.find((a) => a.startsWith('--only='))?.split('=')[1] || 'all'; // all | animes | artists
const LIMIT_ARG = args.find((a) => a.startsWith('--limit='))?.split('=')[1];
const LIMIT = LIMIT_ARG ? parseInt(LIMIT_ARG, 10) : null;
const REPORT_PATH = path.resolve(process.cwd(), 'scripts/backfill-report.json');

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

const CLOUDINARY_FOLDER = process.env.NODE_ENV === 'production' ? 'covers' : 'dev_covers';

const report = {
    generatedAt: new Date().toISOString(),
    mode: DRY_RUN ? 'dry-run' : 'live',
    only: ONLY,
    animes: { updated: 0, skipped: [], errors: [] },
    artists: { updated: 0, skipped: [], errors: [] },
};

const ANIME_QUERY = `
query BackfillAnime($search: String!) {
  animePagination(search: $search, first: 5) {
    data {
      id
      title { romaji english }
      format
      year
      series { nodes { slug } }
      images { nodes { link facet } }
    }
  }
}
`;

const ARTIST_QUERY = `
query BackfillArtist($search: String!) {
  artistPagination(search: $search, first: 5) {
    data {
      id
      name { main native }
      images { nodes { link facet } }
    }
  }
}
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalize(str) {
    return (str || '')
        .toLowerCase()
        .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, '')
        .trim();
}

function pickCoverUrl(imagesConnection) {
    const nodes = imagesConnection?.nodes || [];
    return (
        nodes.find((img) => img.facet === 'LARGE_COVER')?.link ||
        nodes.find((img) => img.facet === 'SMALL_COVER')?.link ||
        nodes[0]?.link ||
        null
    );
}

async function gql(query, variables) {
    const res = await fetch(GRAPHQL_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    if (payload.errors?.length) throw new Error(payload.errors[0].message);
    return payload.data;
}

async function uploadRemoteCover(remoteUrl, prefix, id) {
    const result = await cloudinary.uploader.upload(remoteUrl, {
        folder: CLOUDINARY_FOLDER,
        public_id: `${prefix}_${id}_${Date.now()}`,
        format: 'webp',
        transformation: [
            { width: 800, height: 800, crop: 'limit' },
            { quality: 'auto' },
        ],
    });
    return result.secure_url;
}

async function backfillAnimes() {
    let query = db.select().from(animes).where(isNull(animes.animethemesId)).orderBy(asc(animes.id));
    if (LIMIT) query = query.limit(LIMIT);
    const rows = await query;

    console.log(`\n=== ANIMES: ${rows.length} missing cover_path ===`);

    for (const row of rows) {
        const targetNorm = normalize(row.title);
        if (!targetNorm) {
            report.animes.skipped.push({ id: row.id, title: row.title, reason: 'empty title' });
            continue;
        }

        try {
            const data = await gql(ANIME_QUERY, { search: row.title });
            const candidates = data?.animePagination?.data || [];

            const match = candidates.find(
                (c) =>
                    normalize(c.title?.romaji) === targetNorm ||
                    normalize(c.title?.english) === targetNorm
            );

            const coverUrl = match ? pickCoverUrl(match.images) : null;
            if (!match || !coverUrl) {
                const reason = match ? 'no cover image' : 'no exact match';
                console.log(`  [SKIP] #${row.id} "${row.title}" -> ${reason}`);
                report.animes.skipped.push({ id: row.id, title: row.title, reason });
                await sleep(DELAY_MS);
                continue;
            }

            if (DRY_RUN) {
                console.log(`  [DRY]  #${row.id} "${row.title}" -> matched #${match.id} (${match.year || '?'}) | ${coverUrl}`);
                report.animes.updated++;
                await sleep(DELAY_MS);
                continue;
            }

            const cloudUrl = await uploadRemoteCover(coverUrl, 'anime', row.id);
            const updates = {
                coverPath: cloudUrl,
                ...(!row.titleEnglish && match.title?.english ? { titleEnglish: match.title.english.trim() } : {}),
                ...(!row.format && match.format ? { format: match.format } : {}),
                ...(!row.releaseYear && match.year ? { releaseYear: match.year } : {}),
                ...(!row.seriesSlug && match.series?.nodes?.[0]?.slug ? { seriesSlug: match.series.nodes[0].slug } : {}),
                ...(!row.animethemesId && match.id ? { animethemesId: match.id } : {}),
            };

            try {
                await db.update(animes).set(updates).where(eq(animes.id, row.id));
            } catch (err) {
                if (err.code === '23505' || err.cause?.code === '23505') {
                    delete updates.animethemesId;
                    await db.update(animes).set(updates).where(eq(animes.id, row.id));
                } else {
                    throw err;
                }
            }

            console.log(`  [OK]   #${row.id} "${row.title}" -> ${cloudUrl}`);
            report.animes.updated++;
        } catch (err) {
            console.error(`  [ERR]  #${row.id} "${row.title}" -> ${err.message}`);
            report.animes.errors.push({ id: row.id, title: row.title, error: err.message });
        }

        await sleep(DELAY_MS);
    }

    console.log(
        `Animes done: ${report.animes.updated} updated, ${report.animes.skipped.length} skipped, ${report.animes.errors.length} errors`
    );
}

async function backfillArtists() {
    let query = db.select().from(artists).where(isNull(artists.coverPath)).orderBy(asc(artists.id));
    if (LIMIT) query = query.limit(LIMIT);
    const rows = await query;

    console.log(`\n=== ARTISTS: ${rows.length} missing cover_path ===`);

    for (const row of rows) {
        const targetNorm = normalize(row.name);
        if (!targetNorm || row.name.includes(',')) {
            const reason = !targetNorm ? 'empty name' : 'multi-artist/legacy string';
            console.log(`  [SKIP] #${row.id} "${row.name}" -> ${reason}`);
            report.artists.skipped.push({ id: row.id, name: row.name, reason });
            continue;
        }

        try {
            const data = await gql(ARTIST_QUERY, { search: row.name });
            const candidates = data?.artistPagination?.data || [];

            const match = candidates.find(
                (c) =>
                    normalize(c.name?.main) === targetNorm ||
                    normalize(c.name?.native) === targetNorm
            );

            const coverUrl = match ? pickCoverUrl(match.images) : null;
            if (!match || !coverUrl) {
                const reason = match ? 'no cover image' : 'no exact match';
                console.log(`  [SKIP] #${row.id} "${row.name}" -> ${reason}`);
                report.artists.skipped.push({ id: row.id, name: row.name, reason });
                await sleep(DELAY_MS);
                continue;
            }

            if (DRY_RUN) {
                console.log(`  [DRY]  #${row.id} "${row.name}" -> matched #${match.id} | ${coverUrl}`);
                report.artists.updated++;
                await sleep(DELAY_MS);
                continue;
            }

            const cloudUrl = await uploadRemoteCover(coverUrl, 'artist', row.id);
            const updates = {
                coverPath: cloudUrl,
                ...(!row.nameNative && match.name?.native ? { nameNative: match.name.native.trim() } : {}),
                ...(!row.animethemesId && match.id ? { animethemesId: match.id } : {}),
            };

            try {
                await db.update(artists).set(updates).where(eq(artists.id, row.id));
            } catch (err) {
                if (err.code === '23505' || err.cause?.code === '23505') {
                    delete updates.animethemesId;
                    await db.update(artists).set(updates).where(eq(artists.id, row.id));
                } else {
                    throw err;
                }
            }

            console.log(`  [OK]   #${row.id} "${row.name}" -> ${cloudUrl}`);
            report.artists.updated++;
        } catch (err) {
            console.error(`  [ERR]  #${row.id} "${row.name}" -> ${err.message}`);
            report.artists.errors.push({ id: row.id, name: row.name, error: err.message });
        }

        await sleep(DELAY_MS);
    }

    console.log(
        `Artists done: ${report.artists.updated} updated, ${report.artists.skipped.length} skipped, ${report.artists.errors.length} errors`
    );
}

async function main() {
    console.log(`Mode: ${DRY_RUN ? 'DRY RUN' : 'LIVE'} | Folder: ${CLOUDINARY_FOLDER} | Only: ${ONLY}${LIMIT ? ` | Limit: ${LIMIT}` : ''}`);
    if (ONLY === 'all' || ONLY === 'animes') await backfillAnimes();
    if (ONLY === 'all' || ONLY === 'artists') await backfillArtists();

    await fs.writeFile(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\nReport saved to ${REPORT_PATH}`);
    process.exit(0);
}

main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
});