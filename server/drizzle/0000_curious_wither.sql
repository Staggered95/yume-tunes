-- Current sql file was generated after introspecting the database
-- If you want to run this migration please uncomment this code before executing migrations
/*
CREATE TABLE "hero_banners" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" varchar(255),
	"subtitle" text,
	"image_path" text NOT NULL,
	"target_url" text,
	"banner_type" varchar(50) DEFAULT 'home',
	"display_order" integer DEFAULT 0,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "genres" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(50) NOT NULL,
	CONSTRAINT "genres_name_key" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"quote_text" text NOT NULL,
	"author" varchar(255) NOT NULL,
	"anime" varchar(255),
	"quote_type" varchar(50) DEFAULT 'normal',
	"is_active" boolean DEFAULT true,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(50) NOT NULL,
	"category" varchar(30) NOT NULL,
	"base_weight" real DEFAULT 1 NOT NULL,
	CONSTRAINT "tags_name_key" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"first_name" varchar(100),
	"last_name" varchar(100) DEFAULT NULL,
	"username" varchar(100) NOT NULL,
	"email" varchar(150) NOT NULL,
	"password_hash" varchar(80) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"user_image" text,
	"banner_image" text,
	"role" varchar(20) DEFAULT 'user',
	CONSTRAINT "users_username_key" UNIQUE("username"),
	CONSTRAINT "users_email_key" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "listening_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"song_id" integer,
	"listened_seconds" integer NOT NULL,
	"duration_seconds" integer NOT NULL,
	"was_skipped" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "songs" (
	"id" serial PRIMARY KEY NOT NULL,
	"artist_id" integer,
	"anime_id" integer,
	"duration_seconds" integer,
	"lyrics" text,
	"file_path" text NOT NULL,
	"title" text,
	"song_type" varchar(20),
	"cover_path" varchar(500),
	"season" integer DEFAULT 1,
	CONSTRAINT "songs_file_path_key" UNIQUE("file_path")
);
--> statement-breakpoint
CREATE TABLE "playlists" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"name" varchar(255) NOT NULL,
	"description" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "user_recommendations" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"song_id" integer,
	"affinity_score" real DEFAULT 0,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"reason" varchar(100),
	CONSTRAINT "user_recommendations_user_id_song_id_key" UNIQUE("user_id","song_id")
);
--> statement-breakpoint
CREATE TABLE "artists" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	CONSTRAINT "artists_name_key" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "animes" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" varchar(255) NOT NULL,
	"artist_id" integer,
	"release_year" smallint,
	CONSTRAINT "animes_title_key" UNIQUE("title")
);
--> statement-breakpoint
CREATE TABLE "song_genres" (
	"song_id" integer NOT NULL,
	"genre_id" integer NOT NULL,
	CONSTRAINT "song_genres_pkey" PRIMARY KEY("song_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "song_tags" (
	"song_id" integer NOT NULL,
	"tag_id" integer NOT NULL,
	"weight" real DEFAULT 1 NOT NULL,
	CONSTRAINT "song_tags_pkey" PRIMARY KEY("song_id","tag_id"),
	CONSTRAINT "song_tags_weight_check" CHECK ((weight > (0)::double precision) AND (weight <= (1.0)::double precision))
);
--> statement-breakpoint
CREATE TABLE "liked_songs" (
	"user_id" integer NOT NULL,
	"song_id" integer NOT NULL,
	"liked_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "liked_songs_pkey" PRIMARY KEY("user_id","song_id")
);
--> statement-breakpoint
CREATE TABLE "playlist_songs" (
	"playlist_id" integer NOT NULL,
	"song_id" integer NOT NULL,
	"added_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"position_order" integer,
	CONSTRAINT "playlist_songs_pkey" PRIMARY KEY("playlist_id","song_id")
);
--> statement-breakpoint
CREATE TABLE "song_similarities" (
	"song_id" integer NOT NULL,
	"similar_song_id" integer NOT NULL,
	"similarity_score" real NOT NULL,
	"updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "song_similarities_pkey" PRIMARY KEY("song_id","similar_song_id"),
	CONSTRAINT "song_similarities_check" CHECK (song_id <> similar_song_id)
);
--> statement-breakpoint
ALTER TABLE "listening_history" ADD CONSTRAINT "listening_history_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listening_history" ADD CONSTRAINT "listening_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "songs" ADD CONSTRAINT "songs_anime_id_fkey" FOREIGN KEY ("anime_id") REFERENCES "public"."animes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "songs" ADD CONSTRAINT "songs_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_recommendations" ADD CONSTRAINT "user_recommendations_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_recommendations" ADD CONSTRAINT "user_recommendations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "animes" ADD CONSTRAINT "albums_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_genres" ADD CONSTRAINT "song_genres_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "public"."genres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_genres" ADD CONSTRAINT "song_genres_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_tags" ADD CONSTRAINT "song_tags_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_tags" ADD CONSTRAINT "song_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liked_songs" ADD CONSTRAINT "liked_songs_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liked_songs" ADD CONSTRAINT "liked_songs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlist_songs" ADD CONSTRAINT "playlist_songs_playlist_id_fkey" FOREIGN KEY ("playlist_id") REFERENCES "public"."playlists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlist_songs" ADD CONSTRAINT "playlist_songs_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_similarities" ADD CONSTRAINT "song_similarities_similar_song_id_fkey" FOREIGN KEY ("similar_song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_similarities" ADD CONSTRAINT "song_similarities_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_listening_history_user_recent" ON "listening_history" USING btree ("user_id" timestamptz_ops,"created_at" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_listening_history_user_song" ON "listening_history" USING btree ("user_id" int4_ops,"song_id" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_user_recs_user_score" ON "user_recommendations" USING btree ("user_id" int4_ops,"affinity_score" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_song_tags_tag_id" ON "song_tags" USING btree ("tag_id" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_song_similarities_lookup" ON "song_similarities" USING btree ("song_id" int4_ops,"similarity_score" int4_ops);
*/