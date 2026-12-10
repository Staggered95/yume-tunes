const GRAPHQL_ENDPOINT = 'https://graphql.animethemes.moe/';

const SEARCH_ANIME_QUERY = `
query SearchAnime($search: String!, $first: Int!) {
  animePagination(search: $search, first: $first) {
    data {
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
        });
    }

    return mapped;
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
            variables: { search: query, first },
        }),
    });

    if (!res.ok) {
        throw new Error(`AnimeThemes GraphQL HTTP ${res.status}`);
    }

    const payload = await res.json();
    if (payload.errors?.length) {
        throw new Error(`AnimeThemes GraphQL error: ${payload.errors[0].message}`);
    }

    const rawAnimes = payload.data?.animePagination?.data || [];

    return rawAnimes.map((a) => {
        const animeMeta = {
            animethemesId: a.id,
            title: a.title?.romaji?.trim() || a.title?.english?.trim() || a.slug,
            titleEnglish: a.title?.english?.trim() || null,
            format: a.format || null,
            releaseYear: a.year ?? null,
            slug: a.slug,
            seriesSlug: a.series?.nodes?.[0]?.slug || null,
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
    });
}