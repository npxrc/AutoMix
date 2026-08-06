const { getSmallArt, getFullArt } = require("./getArtSize");
// extract search results from apple music search page
function processArtist(artistJson) {
	const artist = artistJson;
	return {
		id: artist.id,
		name: artist.attributes.name,
		url: artist.attributes.url,
		smallArt: getSmallArt(artist.attributes.artwork.url),
		fullArt: getFullArt(
			artist.attributes.artwork.url,
			artist.attributes.artwork.height,
			artist.attributes.artwork.width
		),
		source: "api",
	};
}
function processAlbum(albumJson) {
	const album = albumJson;
	return {
		id: album.id,
		name: album.attributes.name,
		artistName: album.attributes.artistName,
		url: album.attributes.url,
		smallArt: getSmallArt(album.attributes.artwork.url),
		fullArt: getFullArt(
			album.attributes.artwork.url,
			album.attributes.artwork.height,
			album.attributes.artwork.width
		),
		contentRating: album.attributes.contentRating || null,
		source: "api",
	};
}
function processSong(songJson) {
	const song = songJson;
	return {
		id: song.id,
		name: song.attributes.name,
		artistName: song.attributes.artistName,
		albumName: song.attributes.albumName,
		releaseDate: song.attributes.releaseDate,
		url: song.attributes.url,
		smallArt: getSmallArt(song.attributes.artwork.url),
		fullArt: getFullArt(
			song.attributes.artwork.url,
			song.attributes.artwork.height,
			song.attributes.artwork.width
		),
		contentRating: song.attributes.contentRating || null,
		hasLyrics: song.attributes.hasLyrics || false,
		source: "api",
	};
}
module.exports = function processSearchResults(json) {
	// extract the key from the json object
	const keys = Object.keys(json.resources);
	const toReturn = {
		songs: [],
		albums: [],
		artists: [],
	};
	for (const key of keys) {
		if (key.startsWith("songs")) {
			const songKeys = Object.keys(json.resources[key]);
			for (const k of songKeys) {
				const song = json.resources[key][k];
				toReturn.songs.push(processSong(song));
			}
		} else if (key.startsWith("albums")) {
			const albumKeys = Object.keys(json.resources[key]);
			for (const k of albumKeys) {
				const album = json.resources[key][k];
				toReturn.albums.push(processAlbum(album));
			}
		} else if (key.startsWith("artists")) {
			const artistKeys = Object.keys(json.resources[key]);
			for (const k of artistKeys) {
				const artist = json.resources[key][k];
				toReturn.artists.push(processArtist(artist));
			}
		}
	}
	return toReturn;
};
