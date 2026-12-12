-- 1. Seed 16 Collections (3 Curated from legacy genres + 13 Dynamic from live tags)
INSERT INTO collections (slug, title, subtitle, description, collection_type, filter_rules, is_active)
VALUES
    -- CURATED (migrated from your old hand-picked genres)
    (
        'yumetunes-essentials',
        'YumeTunes Essentials',
        'The definitive all-time anime hall of fame',
        'Hand-picked masterclass tracks that define the library.',
        'curated',
        '{}'::jsonb,
        true
    ),
    (
        'midnight-vibe',
        'Midnight Vibe',
        'Smooth grooves that keep your head nodding',
        'Effortless rhythms and laid-back beats curated for late sessions.',
        'curated',
        '{}'::jsonb,
        true
    ),
    (
        'quite-different',
        'Quite Different',
        'Unhinged chaos & fever-dream bangers',
        'Absurd, over-the-top anime tracks that make you question what you just watched—and hit replay anyway.',
        'curated',
        '{}'::jsonb,
        true
    ),

    -- DYNAMIC (auto-updating from your 41 live tags)
    (
        'late-night-eds',
        'Late Night EDs',
        'Chill & melancholic closings for 2 AM',
        'Wind down with atmospheric anime endings.',
        'dynamic',
        '{"tags": ["melancholic", "slow-ballad", "chill", "bittersweet"], "theme_types": ["ED"], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'main-character-energy',
        'Main Character Energy',
        'Hype OPs & high-octane anthems',
        'Full-throttle openings built for momentum.',
        'dynamic',
        '{"tags": ["hype", "high-energy", "epic"], "theme_types": ["OP"], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'rainy-day-piano',
        'Rainy Day Piano',
        'Soft keys & strings for quiet afternoons',
        'Delicate piano and string arrangements for slow, rainy weather.',
        'dynamic',
        '{"tags": ["piano", "strings", "melancholic"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'j-rock-overdrive',
        'J-Rock Overdrive',
        'Heavy riffs, electric guitars & raw energy',
        'Guitar-driven Japanese rock at full volume.',
        'dynamic',
        '{"tags": ["j-rock", "electric-guitar"], "theme_types": [], "match_mode": "all"}'::jsonb,
        true
    ),
    (
        'bittersweet-goodbyes',
        'Bittersweet Goodbyes',
        'Emotional ballads that hit after the credits',
        'Nostalgic, slow-burning endings that linger long after the final episode.',
        'dynamic',
        '{"tags": ["bittersweet", "nostalgic", "slow-ballad"], "theme_types": ["ED"], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'golden-hour-nostalgia',
        'Golden Hour Nostalgia',
        'Warm, mid-tempo tracks that feel like a memory',
        'Sunlit melodies and uplifting choruses for evening walks.',
        'dynamic',
        '{"tags": ["nostalgic", "mid-tempo", "uplifting"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'dark-and-dramatic',
        'Dark & Dramatic',
        'Intense, mysterious tracks for the final arc',
        'Brooding tension, high stakes, and cinematic scale.',
        'dynamic',
        '{"tags": ["dark", "dramatic", "mysterious", "epic"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'pure-sugar',
        'Pure Sugar & Slice of Life',
        'Cute, bubbly tracks for instant serotonin',
        'Bright, whimsical, and idol-pop favorites.',
        'dynamic',
        '{"tags": ["cute", "idol-pop", "whimsical"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'neon-synths',
        'Neon Synths',
        'Futuristic beats & midnight city vibes',
        'Electronic, synthwave, and city-pop cuts glowing after dark.',
        'dynamic',
        '{"tags": ["electronic", "synth", "synthwave", "city-pop"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'grand-orchestra',
        'Grand Orchestra',
        'Sweeping symphonies & cinematic scores',
        'Orchestral arrangements, strings, and epic instrumentals.',
        'dynamic',
        '{"tags": ["orchestral", "epic", "instrumental"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'acoustic-unplugged',
        'Acoustic Unplugged',
        'Stripped-back guitars & warm vocals',
        'Intimate acoustic sessions and chill melodies.',
        'dynamic',
        '{"tags": ["acoustic", "acoustic-guitar", "chill"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'romantic-moments',
        'Romantic Moments',
        'Heartfelt tracks for quiet confessions',
        'Warm, romantic, and bittersweet love themes.',
        'dynamic',
        '{"tags": ["romantic", "slow-ballad"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    ),
    (
        'duets-and-groups',
        'Duets & Ensemble Casts',
        'Harmonies, bands & character group tracks',
        'Multi-vocal performances and full-cast anthems.',
        'dynamic',
        '{"tags": ["duet-group"], "theme_types": [], "match_mode": "any"}'::jsonb,
        true
    )
ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title,
    subtitle = EXCLUDED.subtitle,
    description = EXCLUDED.description,
    collection_type = EXCLUDED.collection_type,
    filter_rules = EXCLUDED.filter_rules,
    updated_at = NOW();

-- 2. Migrate legacy genres into curated collection_songs
-- Masterclass -> yumetunes-essentials
INSERT INTO collection_songs (collection_id, song_id, position_order)
SELECT c.id, sg.song_id, ROW_NUMBER() OVER (ORDER BY sg.song_id) - 1
FROM collections c
JOIN genres g ON LOWER(g.name) = 'masterclass'
JOIN song_genres sg ON sg.genre_id = g.id
WHERE c.slug = 'yumetunes-essentials'
ON CONFLICT (collection_id, song_id) DO NOTHING;

-- Vibe -> midnight-vibe
INSERT INTO collection_songs (collection_id, song_id, position_order)
SELECT c.id, sg.song_id, ROW_NUMBER() OVER (ORDER BY sg.song_id) - 1
FROM collections c
JOIN genres g ON LOWER(g.name) = 'vibe'
JOIN song_genres sg ON sg.genre_id = g.id
WHERE c.slug = 'midnight-vibe'
ON CONFLICT (collection_id, song_id) DO NOTHING;

-- Quite Different -> quite-different
INSERT INTO collection_songs (collection_id, song_id, position_order)
SELECT c.id, sg.song_id, ROW_NUMBER() OVER (ORDER BY sg.song_id) - 1
FROM collections c
JOIN genres g ON LOWER(g.name) = 'quite different'
JOIN song_genres sg ON sg.genre_id = g.id
WHERE c.slug = 'quite-different'
ON CONFLICT (collection_id, song_id) DO NOTHING;
