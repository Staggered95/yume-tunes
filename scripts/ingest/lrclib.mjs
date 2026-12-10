const LRCLIB_SEARCH = 'https://lrclib.net/api/search';

async function queryLrclib(trackName, artistName) {
    const params = new URLSearchParams({ track_name: trackName });
    if (artistName) params.set('artist_name', artistName);

    const res = await fetch(`${LRCLIB_SEARCH}?${params.toString()}`, {
        headers: { 'User-Agent': 'YumeTunes-Ingest/1.0 (https://yumetunes.duckdns.org)' },
    });

    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
}

function pickBestMatch(results) {
    // Filter out instrumentals and TV-size (<115s) tracks when selecting reference duration
    const fullTracks = results.filter(
        (r) => !r.instrumental && Number(r.duration) >= 115 && Number(r.duration) <= 450
    );

    const pool = fullTracks.length > 0 ? fullTracks : results.filter((r) => !r.instrumental);
    if (pool.length === 0) return null;

    // Prefer entries that actually carry synced timestamps
    const withSynced = pool.find((r) => r.syncedLyrics?.trim());
    return withSynced || pool[0];
}

export async function lookupLrclib(song, artists) {
    const primary = artists[0];
    const attempts = [
        [song.title, primary?.name],
        song.titleNative ? [song.titleNative, primary?.nameNative || primary?.name] : null,
        [song.title, null],
    ].filter(Boolean);

    try {
        for (const [trackName, artistName] of attempts) {
            const results = await queryLrclib(trackName, artistName);
            const best = pickBestMatch(results);
            if (best) {
                const duration = Number(best.duration);
                return {
                    lrclibAttempted: true,
                    referenceDuration: duration >= 115 ? Math.round(duration) : null,
                    ja: best.syncedLyrics?.trim() || null,
                };
            }
        }
    } catch {
        return { lrclibAttempted: false, referenceDuration: null, ja: null };
    }

    return { lrclibAttempted: true, referenceDuration: null, ja: null };
}