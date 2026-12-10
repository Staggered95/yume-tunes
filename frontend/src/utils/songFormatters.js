const LANG_ORDER = ['EN', 'RO', 'JP'];

const LANG_KEY_MAP = {
  EN: 'en',
  RO: 'romaji',
  JP: 'ja',
};

export function formatArtists(song, { includeCharacter = true } = {}) {
  if (Array.isArray(song?.artists) && song.artists.length > 0) {
    return song.artists
      .map((a) =>
        includeCharacter && a.as_character
          ? `${a.name} as ${a.as_character}`
          : a.name
      )
      .join(', ');
  }
  return song?.artist || 'Unknown Artist';
}

export function formatThemeBadge(song) {
  if (song?.theme_type) {
    return song.theme_sequence
      ? `${song.theme_type}${song.theme_sequence}`
      : song.theme_type;
  }
  return song?.song_type || null;
}

export function getAvailableLyricLangs(song) {
  const langs = song?.lyrics_languages;
  if (!langs) return [];
  return LANG_ORDER.filter((code) => Boolean(langs[LANG_KEY_MAP[code]]?.trim()));
}

export function resolveSongLyrics(song, preferredLang = 'EN') {
  const langs = song?.lyrics_languages;

  if (langs) {
    const preferredKey = LANG_KEY_MAP[preferredLang];
    if (preferredKey && langs[preferredKey]?.trim()) {
      return { text: langs[preferredKey], activeLang: preferredLang };
    }

    for (const code of ['RO', 'JP', 'EN']) {
      const text = langs[LANG_KEY_MAP[code]];
      if (text?.trim()) {
        return { text, activeLang: code };
      }
    }
  }

  if (song?.lyrics?.trim()) {
    return { text: song.lyrics, activeLang: null };
  }

  return { text: '', activeLang: null };
}