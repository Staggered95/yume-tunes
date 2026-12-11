const GRAPHQL_ENDPOINT = 'https://graphql.animethemes.moe/';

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

function normalizeText(str = '') {
    return str.toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ').trim();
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

export async function searchAnime(query, first = 10) {
    const res = await fetch(GRAPHQL_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'YumeTunes-Ingest/1.0',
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