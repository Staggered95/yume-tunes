BEGIN;

-- ============================================================
-- 1. SCHEMA CHANGES (artists, animes, songs, song_artists, song_lyrics)
-- ============================================================

-- artists
ALTER TABLE artists
    ADD COLUMN IF NOT EXISTS name_native varchar(255),
    ADD COLUMN IF NOT EXISTS cover_path varchar(500),
    ADD COLUMN IF NOT EXISTS animethemes_id integer;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'artists_animethemes_id_key') THEN
        ALTER TABLE artists ADD CONSTRAINT artists_animethemes_id_key UNIQUE (animethemes_id);
    END IF;
END $$;

-- animes
ALTER TABLE animes
    ADD COLUMN IF NOT EXISTS title_english varchar(255),
    ADD COLUMN IF NOT EXISTS format varchar(20),
    ADD COLUMN IF NOT EXISTS series_slug varchar(255),
    ADD COLUMN IF NOT EXISTS cover_path varchar(500),
    ADD COLUMN IF NOT EXISTS animethemes_id integer;

ALTER TABLE animes DROP CONSTRAINT IF EXISTS albums_artist_id_fkey;
ALTER TABLE animes
    ADD CONSTRAINT albums_artist_id_fkey
    FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE SET NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'animes_animethemes_id_key') THEN
        ALTER TABLE animes ADD CONSTRAINT animes_animethemes_id_key UNIQUE (animethemes_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_animes_series_slug
    ON animes (series_slug ASC NULLS LAST);

-- songs
ALTER TABLE songs
    ADD COLUMN IF NOT EXISTS title_native text,
    ADD COLUMN IF NOT EXISTS theme_type varchar(10),
    ADD COLUMN IF NOT EXISTS theme_sequence smallint,
    ADD COLUMN IF NOT EXISTS animethemes_id integer,
    ADD COLUMN IF NOT EXISTS source_url text,
    ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'songs_anime_animethemes_id_key') THEN
        ALTER TABLE songs ADD CONSTRAINT songs_anime_animethemes_id_key UNIQUE (anime_id, animethemes_id);
    END IF;
END $$;

-- song_artists
CREATE TABLE IF NOT EXISTS song_artists (
    song_id integer NOT NULL,
    artist_id integer NOT NULL,
    as_character varchar(255),
    display_order smallint NOT NULL DEFAULT 1,
    CONSTRAINT song_artists_pkey PRIMARY KEY (song_id, artist_id),
    CONSTRAINT song_artists_song_id_fkey FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE,
    CONSTRAINT song_artists_artist_id_fkey FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_song_artists_artist_id
    ON song_artists (artist_id ASC NULLS LAST);

-- song_lyrics
CREATE TABLE IF NOT EXISTS song_lyrics (
    song_id integer NOT NULL PRIMARY KEY,
    ja text,
    romaji text,
    en text,
    status varchar(20) NOT NULL DEFAULT 'pending_fetch',
    fetch_attempts smallint NOT NULL DEFAULT 0,
    updated_at timestamptz DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT song_lyrics_song_id_fkey FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_song_lyrics_status
    ON song_lyrics (status ASC NULLS LAST);

-- ============================================================
-- 2. ONE-TIME BACKFILL FOR EXISTING ~1,294 SONGS
-- ============================================================

-- Link existing primary artists into song_artists
INSERT INTO song_artists (song_id, artist_id, display_order)
SELECT id, artist_id, 1
FROM songs
WHERE artist_id IS NOT NULL
ON CONFLICT (song_id, artist_id) DO NOTHING;

-- Parse legacy song_type (e.g. OP1, ED2, Opening, Ending) into theme_type + theme_sequence
UPDATE songs
SET
    theme_type = CASE
        WHEN song_type ~* '^(OP|Opening)' THEN 'OP'
        WHEN song_type ~* '^(ED|Ending)' THEN 'ED'
        WHEN song_type ~* '^(IN|Insert)' THEN 'IN'
        ELSE NULL
    END,
    theme_sequence = CASE
        WHEN song_type ~* '^(OP|Opening|ED|Ending|IN|Insert)\s*[0-9]{1,3}$'
            THEN NULLIF(regexp_replace(song_type, '[^0-9]', '', 'g'), '')::smallint
        WHEN song_type ~* '^(OP|Opening|ED|Ending|IN|Insert)$'
            THEN 1
        ELSE NULL
    END
WHERE theme_type IS NULL AND song_type IS NOT NULL;

-- Backfill missing anime cover_path from its songs
UPDATE animes a
SET cover_path = sub.cover_path
FROM (
    SELECT DISTINCT ON (anime_id) anime_id, cover_path
    FROM songs
    WHERE anime_id IS NOT NULL AND cover_path IS NOT NULL AND cover_path <> ''
    ORDER BY anime_id, id ASC
) sub
WHERE a.id = sub.anime_id AND a.cover_path IS NULL;

-- Seed song_lyrics for legacy songs:
-- - Songs that already have legacy lyrics -> marked 'completed' (cron skips them)
-- - Songs without lyrics -> marked 'pending_fetch' (2 AM cron gently processes 25/night)
INSERT INTO song_lyrics (song_id, status, fetch_attempts)
SELECT
    id,
    CASE WHEN lyrics IS NOT NULL AND btrim(lyrics) <> '' THEN 'completed' ELSE 'pending_fetch' END,
    0
FROM songs
ON CONFLICT (song_id) DO NOTHING;

COMMIT;