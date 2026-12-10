CREATE TABLE "song_artists" (
	"song_id" integer NOT NULL,
	"artist_id" integer NOT NULL,
	"as_character" varchar(255),
	"display_order" smallint DEFAULT 1 NOT NULL,
	CONSTRAINT "song_artists_pkey" PRIMARY KEY("song_id","artist_id")
);
--> statement-breakpoint
CREATE TABLE "song_lyrics" (
	"song_id" integer PRIMARY KEY NOT NULL,
	"ja" text,
	"romaji" text,
	"en" text,
	"status" varchar(20) DEFAULT 'pending_fetch' NOT NULL,
	"fetch_attempts" smallint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
ALTER TABLE "animes" DROP CONSTRAINT "albums_artist_id_fkey";
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "google_id" varchar(255);--> statement-breakpoint
ALTER TABLE "songs" ADD COLUMN "title_native" text;--> statement-breakpoint
ALTER TABLE "songs" ADD COLUMN "theme_type" varchar(10);--> statement-breakpoint
ALTER TABLE "songs" ADD COLUMN "theme_sequence" smallint;--> statement-breakpoint
ALTER TABLE "songs" ADD COLUMN "animethemes_id" integer;--> statement-breakpoint
ALTER TABLE "songs" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "songs" ADD COLUMN "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP;--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "name_native" varchar(255);--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "cover_path" varchar(500);--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "animethemes_id" integer;--> statement-breakpoint
ALTER TABLE "animes" ADD COLUMN "title_english" varchar(255);--> statement-breakpoint
ALTER TABLE "animes" ADD COLUMN "format" varchar(20);--> statement-breakpoint
ALTER TABLE "animes" ADD COLUMN "series_slug" varchar(255);--> statement-breakpoint
ALTER TABLE "animes" ADD COLUMN "cover_path" varchar(500);--> statement-breakpoint
ALTER TABLE "animes" ADD COLUMN "animethemes_id" integer;--> statement-breakpoint
ALTER TABLE "song_artists" ADD CONSTRAINT "song_artists_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_artists" ADD CONSTRAINT "song_artists_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_lyrics" ADD CONSTRAINT "song_lyrics_song_id_fkey" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_song_artists_artist_id" ON "song_artists" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "idx_song_lyrics_status" ON "song_lyrics" USING btree ("status");--> statement-breakpoint
ALTER TABLE "animes" ADD CONSTRAINT "albums_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_animes_series_slug" ON "animes" USING btree ("series_slug");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_google_id_unique" UNIQUE("google_id");--> statement-breakpoint
ALTER TABLE "songs" ADD CONSTRAINT "songs_anime_animethemes_id_key" UNIQUE("anime_id","animethemes_id");--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_animethemes_id_key" UNIQUE("animethemes_id");--> statement-breakpoint
ALTER TABLE "animes" ADD CONSTRAINT "animes_animethemes_id_key" UNIQUE("animethemes_id");