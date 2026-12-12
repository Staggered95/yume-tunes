import { pgTable, serial, varchar, text, integer, boolean, timestamp, unique, real, index, foreignKey, smallint, primaryKey, check, jsonb } from "drizzle-orm/pg-core";import { sql } from "drizzle-orm"



export const heroBanners = pgTable("hero_banners", {
	id: serial().primaryKey().notNull(),
	title: varchar({ length: 255 }),
	subtitle: text(),
	imagePath: text("image_path").notNull(),
	targetUrl: text("target_url"),
	bannerType: varchar("banner_type", { length: 50 }).default('home'),
	displayOrder: integer("display_order").default(0),
	isActive: boolean("is_active").default(true),
	createdAt: timestamp("created_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
});

export const genres = pgTable("genres", {
	id: serial().primaryKey().notNull(),
	name: varchar({ length: 50 }).notNull(),
}, (table) => [
	unique("genres_name_key").on(table.name),
]);

export const quotes = pgTable("quotes", {
	id: serial().primaryKey().notNull(),
	quoteText: text("quote_text").notNull(),
	author: varchar({ length: 255 }).notNull(),
	anime: varchar({ length: 255 }),
	quoteType: varchar("quote_type", { length: 50 }).default('normal'),
	isActive: boolean("is_active").default(true),
	createdAt: timestamp("created_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
});

export const tags = pgTable("tags", {
	id: serial().primaryKey().notNull(),
	name: varchar({ length: 50 }).notNull(),
	category: varchar({ length: 30 }).notNull(),
	baseWeight: real("base_weight").default(1).notNull(),
}, (table) => [
	unique("tags_name_key").on(table.name),
]);

export const users = pgTable("users", {
	id: serial().primaryKey().notNull(),
	firstName: varchar("first_name", { length: 100 }),
	lastName: varchar("last_name", { length: 100 }).default(sql`NULL`),
	username: varchar({ length: 100 }).notNull(),
	email: varchar({ length: 150 }).notNull(),
	passwordHash: varchar("password_hash", { length: 80 }),
	createdAt: timestamp("created_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
	userImage: text("user_image"),
	bannerImage: text("banner_image"),
	role: varchar({ length: 20 }).default('user'),
	googleId: varchar('google_id', { length: 255 }).unique(),
}, (table) => [
	unique("users_username_key").on(table.username),
	unique("users_email_key").on(table.email),
]);

export const listeningHistory = pgTable("listening_history", {
	id: serial().primaryKey().notNull(),
	userId: integer("user_id"),
	songId: integer("song_id"),
	listenedSeconds: integer("listened_seconds").notNull(),
	durationSeconds: integer("duration_seconds").notNull(),
	wasSkipped: boolean("was_skipped").default(false),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
	index("idx_listening_history_user_recent").using("btree", table.userId.asc().nullsLast(), table.createdAt.desc().nullsFirst()),
	index("idx_listening_history_user_song").using("btree", table.userId.asc().nullsLast().op("int4_ops"), table.songId.asc().nullsLast().op("int4_ops")),
	foreignKey({
			columns: [table.songId],
			foreignColumns: [songs.id],
			name: "listening_history_song_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "listening_history_user_id_fkey"
		}).onDelete("cascade"),
]);

export const songs = pgTable("songs", {
	id: serial().primaryKey().notNull(),
	artistId: integer("artist_id"),
	animeId: integer("anime_id"),
	durationSeconds: integer("duration_seconds"),
	lyrics: text(),
	filePath: text("file_path").notNull(),
	title: text(),
	titleNative: text("title_native"),
	songType: varchar("song_type", { length: 20 }),
	themeType: varchar("theme_type", { length: 10 }),
	themeSequence: smallint("theme_sequence"),
	coverPath: varchar("cover_path", { length: 500 }),
	season: integer().default(1),
	animethemesId: integer("animethemes_id"),
	sourceUrl: text("source_url"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
	foreignKey({
		columns: [table.animeId],
		foreignColumns: [animes.id],
		name: "songs_anime_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.artistId],
		foreignColumns: [artists.id],
		name: "songs_artist_id_fkey"
	}).onDelete("cascade"),
	unique("songs_file_path_key").on(table.filePath),
	unique("songs_anime_animethemes_id_key").on(table.animeId, table.animethemesId),
]);

export const songArtists = pgTable("song_artists", {
	songId: integer("song_id").notNull(),
	artistId: integer("artist_id").notNull(),
	asCharacter: varchar("as_character", { length: 255 }),
	displayOrder: smallint("display_order").default(1).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.songId],
		foreignColumns: [songs.id],
		name: "song_artists_song_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.artistId],
		foreignColumns: [artists.id],
		name: "song_artists_artist_id_fkey"
	}).onDelete("cascade"),
	primaryKey({ columns: [table.songId, table.artistId], name: "song_artists_pkey" }),
	index("idx_song_artists_artist_id").using("btree", table.artistId.asc().nullsLast()),
]);

export const songLyrics = pgTable("song_lyrics", {
	songId: integer("song_id").primaryKey().notNull(),
	ja: text(),
	romaji: text(),
	en: text(),
	status: varchar({ length: 20 }).default('pending_fetch').notNull(),
	fetchAttempts: smallint("fetch_attempts").default(0).notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
	foreignKey({
		columns: [table.songId],
		foreignColumns: [songs.id],
		name: "song_lyrics_song_id_fkey"
	}).onDelete("cascade"),
	index("idx_song_lyrics_status").using("btree", table.status.asc().nullsLast()),
]);


export const playlists = pgTable("playlists", {
	id: serial().primaryKey().notNull(),
	userId: integer("user_id"),
	name: varchar({ length: 255 }).notNull(),
	description: text(),
	createdAt: timestamp("created_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "playlists_user_id_fkey"
		}).onDelete("cascade"),
]);

export const userRecommendations = pgTable("user_recommendations", {
	id: serial().primaryKey().notNull(),
	userId: integer("user_id"),
	songId: integer("song_id"),
	affinityScore: real("affinity_score").default(0),
	createdAt: timestamp("created_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
	reason: varchar({ length: 100 }),
}, (table) => [
	index("idx_user_recs_user_score").using("btree", table.userId.asc().nullsLast(), table.affinityScore.desc().nullsFirst()),
	foreignKey({
			columns: [table.songId],
			foreignColumns: [songs.id],
			name: "user_recommendations_song_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "user_recommendations_user_id_fkey"
		}).onDelete("cascade"),
	unique("user_recommendations_user_id_song_id_key").on(table.userId, table.songId),
]);

export const artists = pgTable("artists", {
	id: serial().primaryKey().notNull(),
	name: varchar({ length: 255 }).notNull(),
	nameNative: varchar("name_native", { length: 255 }),
	coverPath: varchar("cover_path", { length: 500 }),
	animethemesId: integer("animethemes_id"),
}, (table) => [
	unique("artists_name_key").on(table.name),
	unique("artists_animethemes_id_key").on(table.animethemesId),
]);

export const animes = pgTable("animes", {
	id: serial().primaryKey().notNull(),
	title: varchar({ length: 255 }).notNull(),
	titleEnglish: varchar("title_english", { length: 255 }),
	artistId: integer("artist_id"),
	releaseYear: smallint("release_year"),
	format: varchar({ length: 20 }),
	seriesSlug: varchar("series_slug", { length: 255 }),
	coverPath: varchar("cover_path", { length: 500 }),
	animethemesId: integer("animethemes_id"),
}, (table) => [
	foreignKey({
		columns: [table.artistId],
		foreignColumns: [artists.id],
		name: "albums_artist_id_fkey"
	}).onDelete("set null"),
	unique("animes_title_key").on(table.title),
	unique("animes_animethemes_id_key").on(table.animethemesId),
	index("idx_animes_series_slug").using("btree", table.seriesSlug.asc().nullsLast()),
]);

export const songGenres = pgTable("song_genres", {
	songId: integer("song_id").notNull(),
	genreId: integer("genre_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.genreId],
			foreignColumns: [genres.id],
			name: "song_genres_genre_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.songId],
			foreignColumns: [songs.id],
			name: "song_genres_song_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.songId, table.genreId], name: "song_genres_pkey"}),
]);

export const songTags = pgTable("song_tags", {
	songId: integer("song_id").notNull(),
	tagId: integer("tag_id").notNull(),
	weight: real().default(1).notNull(),
}, (table) => [
	index("idx_song_tags_tag_id").using("btree", table.tagId.asc().nullsLast().op("int4_ops")),
	foreignKey({
			columns: [table.songId],
			foreignColumns: [songs.id],
			name: "song_tags_song_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.tagId],
			foreignColumns: [tags.id],
			name: "song_tags_tag_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.songId, table.tagId], name: "song_tags_pkey"}),
	check("song_tags_weight_check", sql`(weight > (0)::double precision) AND (weight <= (1.0)::double precision)`),
]);

export const likedSongs = pgTable("liked_songs", {
	userId: integer("user_id").notNull(),
	songId: integer("song_id").notNull(),
	likedAt: timestamp("liked_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
	foreignKey({
			columns: [table.songId],
			foreignColumns: [songs.id],
			name: "liked_songs_song_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "liked_songs_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.songId], name: "liked_songs_pkey"}),
]);

export const playlistSongs = pgTable("playlist_songs", {
	playlistId: integer("playlist_id").notNull(),
	songId: integer("song_id").notNull(),
	addedAt: timestamp("added_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
	positionOrder: integer("position_order"),
}, (table) => [
	foreignKey({
			columns: [table.playlistId],
			foreignColumns: [playlists.id],
			name: "playlist_songs_playlist_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.songId],
			foreignColumns: [songs.id],
			name: "playlist_songs_song_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.playlistId, table.songId], name: "playlist_songs_pkey"}),
]);

export const songSimilarities = pgTable("song_similarities", {
	songId: integer("song_id").notNull(),
	similarSongId: integer("similar_song_id").notNull(),
	similarityScore: real("similarity_score").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
	index("idx_song_similarities_lookup").using("btree", table.songId.asc().nullsLast(), table.similarityScore.desc().nullsFirst()),
	foreignKey({
			columns: [table.similarSongId],
			foreignColumns: [songs.id],
			name: "song_similarities_similar_song_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.songId],
			foreignColumns: [songs.id],
			name: "song_similarities_song_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.songId, table.similarSongId], name: "song_similarities_pkey"}),
	check("song_similarities_check", sql`song_id <> similar_song_id`),
]);

export const ingestQueue = pgTable("ingest_queue", {
	id: serial().primaryKey().notNull(),
	submittedBy: integer("submitted_by"),
	reviewedBy: integer("reviewed_by"),
	status: varchar({ length: 20 }).default('pending').notNull(),
	trackKey: varchar("track_key", { length: 255 }).notNull(),
	animePayload: jsonb("anime_payload").notNull(),
	songPayload: jsonb("song_payload").notNull(),
	artistsPayload: jsonb("artists_payload").default(sql`'[]'::jsonb`).notNull(),
	youtubeUrl: text("youtube_url").notNull(),
	youtubeTitle: text("youtube_title"),
	youtubeChannel: varchar("youtube_channel", { length: 255 }),
	youtubeThumbnail: text("youtube_thumbnail"),
	youtubeDuration: integer("youtube_duration"),
	matchScore: integer("match_score"),
	lrclibJa: text("lrclib_ja"),
	lrclibAttempted: boolean("lrclib_attempted").default(false).notNull(),
	songId: integer("song_id"),
	notes: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.submittedBy],
		foreignColumns: [users.id],
		name: "ingest_queue_submitted_by_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.reviewedBy],
		foreignColumns: [users.id],
		name: "ingest_queue_reviewed_by_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.songId],
		foreignColumns: [songs.id],
		name: "ingest_queue_song_id_fkey"
	}).onDelete("set null"),
	index("idx_ingest_queue_status").using("btree", table.status.asc().nullsLast(), table.createdAt.desc().nullsFirst()),
	index("idx_ingest_queue_track_key").using("btree", table.trackKey.asc().nullsLast()),
	check("ingest_queue_status_check", sql`status IN ('pending', 'approved', 'completed', 'rejected')`),
]);


export const collections = pgTable('collections', {
    id: serial('id').primaryKey(),
    slug: varchar('slug', { length: 120 }).notNull().unique(),
    title: varchar('title', { length: 200 }).notNull(),
    subtitle: varchar('subtitle', { length: 300 }),
    description: text('description'),
    coverPath: varchar('cover_path', { length: 500 }),
    collectionType: varchar('collection_type', { length: 20 }).notNull().default('dynamic'),
    filterRules: jsonb('filter_rules').notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const collectionSongs = pgTable(
    'collection_songs',
    {
        collectionId: integer('collection_id')
            .notNull()
            .references(() => collections.id, { onDelete: 'cascade' }),
        songId: integer('song_id')
            .notNull()
            .references(() => songs.id, { onDelete: 'cascade' }),
        positionOrder: integer('position_order').notNull().default(0),
        addedAt: timestamp('added_at', { withTimezone: true }).defaultNow(),
    },
    (table) => [primaryKey({ columns: [table.collectionId, table.songId] })]
);
