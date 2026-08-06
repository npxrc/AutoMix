const cheerio = require("cheerio");
const fs = require("fs");
const path = require("path");
const { getFullArt, getSmallArt } = require("./getArtSize");
function processArtists(artistJson) {
	return artistJson.items.map((item) => {
		try {
			return {
				id: item.contentDescriptor.identifiers.storeAdamID,
				name: item.title,
				url: item.contentDescriptor.url,
				smallArt: item.artwork
					? getSmallArt(item.artwork.dictionary.url)
					: null,
				fullArt: item.artwork
					? getFullArt(
							item.artwork.dictionary.url,
							item.artwork.dictionary.height,
							item.artwork.dictionary.width
						)
					: null,
				source: "scrape",
			};
		} catch (error) {
			console.error(`Error processing artist ${item.title}: ${error}`);
		}
	});
}
function processAlbums(albumJson) {
	return albumJson.items.map((item) => {
		try {
			return {
				id: item.contentDescriptor.identifiers.storeAdamID,
				name: item.titleLinks[0].title,
				artistName: item.subtitleLinks[0].title,
				url: item.contentDescriptor.url,
				smallArt: item.artwork
					? getSmallArt(item.artwork.dictionary.url)
					: null,
				fullArt: item.artwork
					? getFullArt(
							item.artwork.dictionary.url,
							item.artwork.dictionary.height,
							item.artwork.dictionary.width
						)
					: null,
				trackCount: item.trackCount,
				contentRating: item.showExplicitContentBadge
					? "explicit"
					: null,
				source: "scrape",
			};
		} catch (error) {
			console.error(`Error processing album ${item.title}: ${error}`);
		}
	});
}
function processSongs(songJson) {
	return songJson.items.map((item) => {
		try {
			return {
				id: item.contentDescriptor.identifiers.storeAdamID,
				name: item.title,
				artistName: item.subtitleLinks
					.map((link) => link.title)
					.join(", "),
				url: item.contentDescriptor.url,
				smallArt: item.artwork
					? getSmallArt(item.artwork.dictionary.url)
					: null,
				fullArt: item.artwork
					? getFullArt(
							item.artwork.dictionary.url,
							item.artwork.dictionary.height,
							item.artwork.dictionary.width
						)
					: null,
				contentRating: item.showExplicitBadge ? "explicit" : null,
				source: "scrape",
			};
		} catch (error) {
			console.error(`Error processing song ${item.title}: ${error}`);
		}
	});
}

module.exports = function processScrapeResults(html) {
	const $ = cheerio.load(html);
	const serverData = $("script#serialized-server-data").html();
	fs.writeFileSync(
		path.join(
			__dirname,
			"../debug/searchAM-Scrape-Serialized-Server-Data.json"
		),
		JSON.stringify(JSON.parse(serverData), null, 4)
	);
	if (!serverData) {
		console.error("No serialized server data found in the HTML.");
		return { error: "No serialized server data found in the HTML." };
	}
	const data = JSON.parse(serverData);
	const sections = data.data[0].data.sections;
	const songsSection = sections.find(
		(section) => section.header?.item.titleLink.title === "Songs"
	);
	const albumsSection = sections.find(
		(section) => section.header?.item.titleLink.title === "Albums"
	);
	const artistsSection = sections.find(
		(section) => section.header?.item.titleLink.title === "Artists"
	);
	const results = {
		songs: songsSection ? processSongs(songsSection) : [],
		albums: albumsSection ? processAlbums(albumsSection) : [],
		artists: artistsSection ? processArtists(artistsSection) : [],
	};
	return results;
};
