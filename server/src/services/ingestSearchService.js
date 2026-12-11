import ytSearch from 'yt-search';

const GRAPHQL_ENDPOINT = 'https://graphql.animethemes.moe/';
const LRCLIB_SEARCH = 'https://lrclib.net/api/search';
const USER_AGENT = 'YumeTunes-Ingest/1.0 (https://yumetunes.duckdns.org)';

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
    /\b(lyrics?|romaji|kanji|eng(?:lish)?\s*sub|viet\s*sub|sub\s*esp|sub\s*indo|kara(?:oke)?|color\s*coded|mad)\b|歌詞|和訳/i;

const COVER_CHANNEL_RX = /piano|cover|karaoke|lo-?fi|instrumental|guitar|violin/i;

const TITLE_BOILERPLATE = new Set([
    'official', 'audio', 'video', 'mv', 'pv', 'full', 'ver', 'version', 'cv',
    'feat', 'ft', 'op', 'ed', 'opening', 'ending', 'theme', 'ost', 'insert',
    'song', 'character', 'tv', 'anime', 'hd', 'hq', 'topic', 'music', 'single',
    'album', 'size', 'edit', 'with', 'lyrics', 'lyric', 'romaji', 'kanji',
]);

function normalizeText(str = '') {
    return str.toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ').trim();
}

function normalizeCompact(str = '') {
    return str.toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, '');
}

function stripParens(str = '') {
    return str.replace(/\s*[\(\[【「].*?[\)\]】」]\s*/g, ' ').trim();
}

const SEARCH_ANIME_QUERY = `
fragment AnimeFields on Anime {
  id
  title { romaji english }
  format
  year
  slug
  series { nodes { slug name } }
  images { nodes { link facet } }
  animethemes {
    type
    sequence
    slug
    song {
      id
      title { romaji native }
      performances {
        as
        alias
        artist {
          id
          name { main native }
          images { nodes { link facet } }
        }
        member {
          id
          name { main }
        }
      }
    }
  }
}

query SearchAnime($search: String!, $first: Int!, $seriesFirst: Int!) {
  animePagination(search: $search, first: $first) {
    data {
      ...AnimeFields
    }
  }
  seriesPagination(search: $search, first: $seriesFirst) {
    data {
      slug
      name
      anime(first: 25) {
        nodes {
          ...AnimeFields
        }
      }
    }
  }
}
`;

function pickCoverUrl(imagesConnection) {
    const nodes = imagesConnection?.nodes || [];
    return (
        nodes.find((img) => img.facet === 'LARGE_COVER')?.link ||
        nodes.find((img) => img.facet === 'SMALL_COVER')?.link ||
        nodes[0]?.link ||
        null
    );
}

function mapArtists(performances = []) {
    const seen = new Set();
    const mapped = [];

    for (const perf of performances) {
        const artist = perf?.artist;
        if (!artist?.name?.main) continue;

        const key = artist.id ? `id:${artist.id}` : `name:${artist.name.main.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);

        mapped.push({
            animethemesId: artist.id ?? null,
            name: artist.name.main.trim(),
            nameNative: artist.name.native?.trim() || null,
            coverUrl: pickCoverUrl(artist.images),
            asCharacter: perf.as?.trim() || null,
            displayOrder: mapped.length + 1,
        });
    }

    return mapped;
}

function mapRawAnime(a, fallbackSeriesSlug = null) {
    const animeMeta = {
        animethemesId: a.id,
        title: a.title?.romaji?.trim() || a.title?.english?.trim() || a.slug,
        titleEnglish: a.title?.english?.trim() || null,
        format: a.format || null,
        releaseYear: a.year ?? null,
        slug: a.slug,
        seriesSlug: a.series?.nodes?.[0]?.slug || fallbackSeriesSlug,
        coverUrl: pickCoverUrl(a.images),
    };

    const seenSongs = new Set();
    const tracks = [];

    for (const theme of a.animethemes || []) {
        if (!theme?.song?.title?.romaji && !theme?.song?.title?.native) continue;

        const songId = theme.song.id;
        if (songId && seenSongs.has(songId)) continue;
        if (songId) seenSongs.add(songId);

        const themeType = theme.type ? theme.type.toUpperCase() : null;
        const themeSequence = theme.sequence ?? 1;

        tracks.push({
            key: `${a.id}:${songId || theme.slug}`,
            anime: animeMeta,
            song: {
                animethemesId: songId ?? null,
                title: theme.song.title.romaji?.trim() || theme.song.title.native?.trim(),
                titleNative: theme.song.title.native?.trim() || null,
                themeType,
                themeSequence,
                songType: theme.slug || (themeType ? `${themeType}${themeSequence}` : null),
            },
            artists: mapArtists(theme.song.performances),
        });
    }

    return { ...animeMeta, tracks };
}

// === 1. ANIMETHEMES SEARCH (GraphQL) ===
export async function searchAnimeThemes(query, first = 10) {
    const res = await fetch(GRAPHQL_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
            query: SEARCH_ANIME_QUERY,
            variables: { search: query, first, seriesFirst: 3 },
        }),
        signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
        throw new Error(`AnimeThemes GraphQL HTTP ${res.status}`);
    }

    const payload = await res.json();
    if (payload.errors?.length) {
        throw new Error(`AnimeThemes GraphQL error: ${payload.errors[0].message}`);
    }

    const seenIds = new Set();
    const directResults = [];

    for (const a of payload.data?.animePagination?.data || []) {
        if (!a?.id || seenIds.has(a.id)) continue;
        seenIds.add(a.id);
        directResults.push(mapRawAnime(a));
    }

    const seriesExtras = [];
    for (const series of payload.data?.seriesPagination?.data || []) {
        for (const a of series?.anime?.nodes || []) {
            if (!a?.id || seenIds.has(a.id)) continue;
            seenIds.add(a.id);
            seriesExtras.push(mapRawAnime(a, series.slug || null));
        }
    }

    const queryTokens = normalizeText(query).split(' ').filter((t) => t.length >= 2);
    const matchesQuery = (anime) => {
        if (queryTokens.length === 0) return false;
        const hay = normalizeText(`${anime.title} ${anime.titleEnglish || ''}`);
        return queryTokens.every((tok) => hay.includes(tok));
    };

    seriesExtras.sort((a, b) => {
        const matchDiff = Number(matchesQuery(b)) - Number(matchesQuery(a));
        if (matchDiff !== 0) return matchDiff;
        return (a.releaseYear ?? 9999) - (b.releaseYear ?? 9999);
    });

    return [...directResults, ...seriesExtras];
}

// === 2. LRCLIB LOOKUP ===
async function queryLrclib(trackName, artistName) {
    const params = new URLSearchParams({ track_name: trackName });
    if (artistName) params.set('artist_name', artistName);

    const res = await fetch(`${LRCLIB_SEARCH}?${params.toString()}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
}

function pickBestLrcMatch(results) {
    const fullTracks = results.filter(
        (r) => !r.instrumental && Number(r.duration) >= 115 && Number(r.duration) <= 450
    );
    const pool = fullTracks.length > 0 ? fullTracks : results.filter((r) => !r.instrumental);
    if (pool.length === 0) return null;
    return pool.find((r) => r.syncedLyrics?.trim()) || pool[0];
}

export async function lookupLrclib(song, artists = []) {
    const primary = artists[0];
    if (!primary?.name && !primary?.nameNative) {
        return { lrclibAttempted: false, referenceDuration: null, ja: null, matchedTitle: null };
    }

    const isMultiWordTitle = (song.title || '').trim().split(/\s+/).length >= 2;
    const attempts = [
        [song.title, primary?.name],
        song.titleNative ? [song.titleNative, primary?.nameNative || primary?.name] : null,
        primary?.asCharacter ? [song.title, primary.asCharacter] : null,
        isMultiWordTitle ? [song.title, null] : null,
    ].filter(Boolean);

    try {
        for (const [trackName, artistName] of attempts) {
            const results = await queryLrclib(trackName, artistName);
            const best = pickBestLrcMatch(results);
            if (best) {
                const duration = Number(best.duration);
                return {
                    lrclibAttempted: true,
                    referenceDuration: duration >= 115 ? Math.round(duration) : null,
                    ja: best.syncedLyrics?.trim() || null,
                    matchedTitle: best.trackName?.trim() || null,
                };
            }
        }
    } catch {
        return { lrclibAttempted: false, referenceDuration: null, ja: null, matchedTitle: null };
    }

    return { lrclibAttempted: true, referenceDuration: null, ja: null, matchedTitle: null };
}

// === 3. YOUTUBE SEARCH & SCORING ===
function buildTitleTargets(song, extraTitles = []) {
    const raw = [song.title, song.titleNative, ...extraTitles].filter(Boolean);
    const expanded = [];
    for (const t of raw) {
        expanded.push(t);
        const base = stripParens(t);
        if (base && base !== t) expanded.push(base);
    }

    const normSet = new Set();
    const compactSet = new Set();
    for (const t of expanded) {
        const n = normalizeText(t);
        const c = normalizeCompact(t);
        if (n) normSet.add(n);
        if (c) compactSet.add(c);
    }
    return { normTargets: [...normSet], compactTargets: [...compactSet] };
}

function evaluateTitleMatch(rawTitle, song, artists, anime, extraTitles = []) {
    const { normTargets, compactTargets } = buildTitleTargets(song, extraTitles);
    if (normTargets.length === 0) return { delta: 0, exact: false, reason: null };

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

    const rawSegments = rawTitle.split(/[-–—|\/\(\)\[\]【】「」『』]+/).filter((s) => s.trim());
    const segments = rawSegments.map(normalizeText).filter(Boolean);
    const compactSegments = rawSegments.map(normalizeCompact).filter(Boolean);

    for (let i = 0; i < segments.length; i++) {
        if (normTargets.includes(segments[i]) || compactTargets.includes(compactSegments[i])) {
            return { delta: 30, exact: true, reason: 'exact title match (+30)' };
        }
    }

    const compactFull = normalizeCompact(rawTitle);
    if (compactTargets.some((c) => c.length >= 6 && compactFull.includes(c))) {
        return { delta: 25, exact: true, reason: 'compact title match (+25)' };
    }

    for (const seg of segments) {
        for (const target of normTargets) {
            if (!seg.includes(target)) continue;
            const targetWords = new Set(target.split(' '));
            const leftover = seg
                .split(' ')
                .filter((w) => w && !targetWords.has(w) && !allowedTokens.has(w) && !/^(op|ed|in)?\d+$/.test(w));

            if (leftover.length === 0) {
                return { delta: 25, exact: true, reason: 'clean title match (+25)' };
            }
            return {
                delta: -30,
                exact: false,
                reason: `title mismatch extra words: ${leftover.join(', ')} (-30)`,
            };
        }
    }

    return { delta: -20, exact: false, reason: 'no title match (-20)' };
}

export function scoreCandidate(item, song, artists, referenceDuration, anime = null, extraTitles = []) {
    const title = item.title || '';
    const channel = item.channel || '';
    const duration = Number(item.duration) || 0;
    const reasons = [];

    if (duration < 110 || duration > 480) {
        return {
            score: -999, rejected: true, isTopic: false, exactTitle: false,
            artistMatch: false, animeMatch: false, durationDiff: null,
            reasons: [`duration ${duration}s out of range`],
        };
    }

    for (const rx of REJECT_PATTERNS) {
        if (rx.test(title)) {
            return {
                score: -999, rejected: true, isTopic: false, exactTitle: false,
                artistMatch: false, animeMatch: false, durationDiff: null,
                reasons: ['filtered (cover/instrumental/tv-size)'],
            };
        }
    }

    let score = 0;
    const isTopic = /\s-\sTopic$/i.test(channel);

    if (isTopic) {
        score += 45;
        reasons.push('Topic channel (+45)');
    } else if (/official|vevo|records|music/i.test(channel)) {
        score += 15;
        reasons.push('official channel (+15)');
    }

    if (!isTopic && COVER_CHANNEL_RX.test(channel)) {
        score -= 40;
        reasons.push('cover/instrumental channel (-40)');
    }
    if (!isTopic && FAN_UPLOAD_PENALTY_RX.test(title)) {
        score -= 25;
        reasons.push('fan lyrics/sub upload (-25)');
    }

    const normChannel = normalizeText(channel);
    const normTitle = normalizeText(title);
    const artistTokens = artists
        .flatMap((a) => [a?.name, a?.nameNative, a?.asCharacter])
        .filter(Boolean)
        .map(normalizeText);
    const artistMatch = artistTokens.some((tok) => tok && (normChannel.includes(tok) || normTitle.includes(tok)));
    if (artistMatch) {
        score += 20;
        reasons.push('artist/character match (+20)');
    }

    const animeTokens = [
        anime?.title,
        anime?.titleEnglish,
        (anime?.titleEnglish || anime?.title || '').split(/[:\-–—]/)[0],
    ]
        .filter(Boolean)
        .map(normalizeText)
        .filter((t) => t.length >= 4);
    const animeMatch = animeTokens.some((tok) => normTitle.includes(tok) || normChannel.includes(tok));
    if (animeMatch) {
        score += 15;
        reasons.push('anime match (+15)');
    }

    const titleEval = evaluateTitleMatch(title, song, artists, anime, extraTitles);
    score += titleEval.delta;
    if (titleEval.reason) reasons.push(titleEval.reason);

    let durationDiff = null;
    if (referenceDuration) {
        durationDiff = Math.abs(duration - referenceDuration);
        if (durationDiff <= 3) {
            score += 35;
            reasons.push(`duration ±${durationDiff}s (+35)`);
        } else if (durationDiff <= 8) {
            score += 20;
            reasons.push(`duration ±${durationDiff}s (+20)`);
        } else if (durationDiff <= 15) {
            score += 5;
            reasons.push(`duration ±${durationDiff}s (+5)`);
        } else if (durationDiff >= 25) {
            score -= 40;
            reasons.push(`duration off by ${durationDiff}s (-40)`);
        }
    } else if (duration >= 180 && duration <= 330) {
        score += 10;
        reasons.push('typical full-song length (+10)');
    }

    return {
        score,
        rejected: false,
        isTopic,
        exactTitle: titleEval.exact,
        artistMatch,
        animeMatch,
        durationDiff,
        reasons,
    };
}

async function runYtSearch(query, limit = 8) {
    const res = await ytSearch(query);
    const videos = Array.isArray(res?.videos) ? res.videos.slice(0, limit) : [];
    return videos.map((v) => ({
        id: v.videoId,
        title: v.title,
        channel: v.author?.name || '',
        duration: Number(v.seconds) || 0,
        thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
        url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
    }));
}

export async function matchTrackCandidates(song, artists = [], anime = null) {
    const lrc = await lookupLrclib(song, artists);
    const extraTitles = lrc.matchedTitle ? [lrc.matchedTitle] : [];

    const primary = artists[0];
    const querySet = new Set();
    const shortAnime = (anime?.titleEnglish || anime?.title || '').split(/[:\-–—]/)[0].trim();
    const isShortTitle = normalizeText(song.title).split(' ').length <= 1;

    if (!primary) {
        if (shortAnime) {
            querySet.add(`${shortAnime} ${song.title}`.trim());
            if (song.songType) querySet.add(`${shortAnime} ${song.songType} ${song.title}`.trim());
        }
        if (anime?.title && anime.title !== shortAnime) {
            querySet.add(`${anime.title} ${song.title}`.trim());
        }
        if (querySet.size === 0) querySet.add(`${song.title} anime`.trim());
    } else {
        if (primary.asCharacter) querySet.add(`${primary.asCharacter} ${primary.name} ${song.title}`.trim());
        if (isShortTitle && shortAnime) querySet.add(`${shortAnime} ${song.title} ${primary.name}`.trim());
        querySet.add(`${primary.name} ${song.title}`.trim());
        const nativeTitle = song.titleNative || extraTitles[0] || song.title;
        querySet.add(`${primary.nameNative || primary.name} ${nativeTitle}`.trim());
        querySet.add(`${primary.asCharacter || primary.name} ${song.title} Topic`.trim());
    }

    const seenIds = new Set();
    const candidates = [];

    for (const q of [...querySet].filter(Boolean)) {
        try {
            const raw = await runYtSearch(q, 8);
            for (const item of raw) {
                if (!item.id || seenIds.has(item.id)) continue;
                seenIds.add(item.id);
                const evaluation = scoreCandidate(item, song, artists, lrc.referenceDuration, anime, extraTitles);
                candidates.push({ ...item, ...evaluation });
            }

            const bestSoFar = candidates.filter((c) => !c.rejected).sort((a, b) => b.score - a.score)[0];
            if (bestSoFar && bestSoFar.isTopic && bestSoFar.exactTitle && bestSoFar.score >= 95) break;
        } catch {
            // continue to next query if one fails
        }
    }

    const sorted = candidates.sort((a, b) => b.score - a.score);
    const recommended = sorted.filter((c) => !c.rejected).slice(0, 5);
    const all = sorted.slice(0, 10);

    return {
        lrclib: lrc,
        best: recommended[0] || all[0] || null,
        recommended,
        all,
    };
}