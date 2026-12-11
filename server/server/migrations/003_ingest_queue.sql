CREATE TABLE IF NOT EXISTS ingest_queue (
    id SERIAL PRIMARY KEY,
    submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    track_key VARCHAR(255) NOT NULL,
    anime_payload JSONB NOT NULL,
    song_payload JSONB NOT NULL,
    artists_payload JSONB NOT NULL DEFAULT '[]'::jsonb,
    youtube_url TEXT NOT NULL,
    youtube_title TEXT,
    youtube_channel VARCHAR(255),
    youtube_thumbnail TEXT,
    youtube_duration INTEGER,
    match_score INTEGER,
    lrclib_ja TEXT,
    lrclib_attempted BOOLEAN NOT NULL DEFAULT FALSE,
    song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ingest_queue_status_check CHECK (status IN ('pending', 'approved', 'completed', 'rejected'))
);

CREATE INDEX IF NOT EXISTS idx_ingest_queue_status ON ingest_queue(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ingest_queue_track_key ON ingest_queue(track_key);
