import { relations } from "drizzle-orm/relations";
import { songs, listeningHistory, users, animes, artists, playlists, userRecommendations, genres, songGenres, songTags, tags, likedSongs, playlistSongs, songSimilarities } from "./schema.js";

export const listeningHistoryRelations = relations(listeningHistory, ({one}) => ({
	song: one(songs, {
		fields: [listeningHistory.songId],
		references: [songs.id]
	}),
	user: one(users, {
		fields: [listeningHistory.userId],
		references: [users.id]
	}),
}));

export const songsRelations = relations(songs, ({one, many}) => ({
	listeningHistories: many(listeningHistory),
	anime: one(animes, {
		fields: [songs.animeId],
		references: [animes.id]
	}),
	artist: one(artists, {
		fields: [songs.artistId],
		references: [artists.id]
	}),
	userRecommendations: many(userRecommendations),
	songGenres: many(songGenres),
	songTags: many(songTags),
	likedSongs: many(likedSongs),
	playlistSongs: many(playlistSongs),
	songSimilarities_similarSongId: many(songSimilarities, {
		relationName: "songSimilarities_similarSongId_songs_id"
	}),
	songSimilarities_songId: many(songSimilarities, {
		relationName: "songSimilarities_songId_songs_id"
	}),
}));

export const usersRelations = relations(users, ({many}) => ({
	listeningHistories: many(listeningHistory),
	playlists: many(playlists),
	userRecommendations: many(userRecommendations),
	likedSongs: many(likedSongs),
}));

export const animesRelations = relations(animes, ({one, many}) => ({
	songs: many(songs),
	artist: one(artists, {
		fields: [animes.artistId],
		references: [artists.id]
	}),
}));

export const artistsRelations = relations(artists, ({many}) => ({
	songs: many(songs),
	animes: many(animes),
}));

export const playlistsRelations = relations(playlists, ({one, many}) => ({
	user: one(users, {
		fields: [playlists.userId],
		references: [users.id]
	}),
	playlistSongs: many(playlistSongs),
}));

export const userRecommendationsRelations = relations(userRecommendations, ({one}) => ({
	song: one(songs, {
		fields: [userRecommendations.songId],
		references: [songs.id]
	}),
	user: one(users, {
		fields: [userRecommendations.userId],
		references: [users.id]
	}),
}));

export const songGenresRelations = relations(songGenres, ({one}) => ({
	genre: one(genres, {
		fields: [songGenres.genreId],
		references: [genres.id]
	}),
	song: one(songs, {
		fields: [songGenres.songId],
		references: [songs.id]
	}),
}));

export const genresRelations = relations(genres, ({many}) => ({
	songGenres: many(songGenres),
}));

export const songTagsRelations = relations(songTags, ({one}) => ({
	song: one(songs, {
		fields: [songTags.songId],
		references: [songs.id]
	}),
	tag: one(tags, {
		fields: [songTags.tagId],
		references: [tags.id]
	}),
}));

export const tagsRelations = relations(tags, ({many}) => ({
	songTags: many(songTags),
}));

export const likedSongsRelations = relations(likedSongs, ({one}) => ({
	song: one(songs, {
		fields: [likedSongs.songId],
		references: [songs.id]
	}),
	user: one(users, {
		fields: [likedSongs.userId],
		references: [users.id]
	}),
}));

export const playlistSongsRelations = relations(playlistSongs, ({one}) => ({
	playlist: one(playlists, {
		fields: [playlistSongs.playlistId],
		references: [playlists.id]
	}),
	song: one(songs, {
		fields: [playlistSongs.songId],
		references: [songs.id]
	}),
}));

export const songSimilaritiesRelations = relations(songSimilarities, ({one}) => ({
	song_similarSongId: one(songs, {
		fields: [songSimilarities.similarSongId],
		references: [songs.id],
		relationName: "songSimilarities_similarSongId_songs_id"
	}),
	song_songId: one(songs, {
		fields: [songSimilarities.songId],
		references: [songs.id],
		relationName: "songSimilarities_songId_songs_id"
	}),
}));