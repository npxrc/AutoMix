const axios = require("axios");
const processSearchResults = require("./processSearchResults");
const processScrapeResults = require("./processScrapeResults");
const getProtectedUrl = require("./getProtectedUrl");
const levenshtein = require("./levenshtein");
const fs = require("fs");
const path = require("path");
require("dotenv").config();
module.exports = async function searchAM(songname, userAgent) {
	// first search using the suggestions api
	let suggestions = await getProtectedUrl(
		`https://amp-api-edge.music.apple.com/v1/catalog/us/search/suggestions?art%5Burl%5D=f&fields%5Balbums%5D=artistName%2Cartwork%2CcontentRating%2Cname%2CplayParams%2Curl&fields%5Bartists%5D=url%2Cname%2Cartwork&format%5Bresources%5D=map&kinds=terms%2CtopResults&l=en-US&limit%5Bresults%3Aterms%5D=5&limit%5Bresults%3AtopResults%5D=10&omit%5Bresource%5D=autos&platform=web&term=${encodeURIComponent(songname)}&types=activities%2Calbums%2Cartists%2Ceditorial-items%2Cmusic-movies%2Cmusic-videos%2Cplaylists%2Crecord-labels%2Csongs%2Cstations%2Ctv-episodes&with=naturalLanguage`,
		userAgent
	)
		.then((response) => {
			fs.writeFileSync(
				path.join(__dirname, "../debug/searchAM-API-Response.json"),
				JSON.stringify(response.data, null, 4)
			);
			let processed = processSearchResults(response.data);
			fs.writeFileSync(
				path.join(__dirname, "../debug/searchAM-API-Processed.json"),
				JSON.stringify(processed, null, 4)
			);
			return processed;
		})
		.catch((error) => {
			console.error(
				"Error fetching suggestions from Apple Music API:",
				error
			);
			return [];
		});

	// then search by scraping
	let scrape = await axios
		.get(
			`https://music.apple.com/us/search?term=${encodeURIComponent(songname)}`,
			{
				headers: {
					"User-Agent":
						userAgent ||
						"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
				},
			}
		)
		.then((response) => {
			// raw html is not saved because server json is saved in processscraperesults
			let processed = processScrapeResults(response.data);
			fs.writeFileSync(
				path.join(__dirname, "../debug/searchAM-Scrape-Processed.json"),
				JSON.stringify(processed, null, 4)
			);
			return processed;
		});

	// for each section (songs albums artists) combine results from both searches, preferring the API results if they exist
	const combinedResults = {
		songs: [],
		albums: [],
		artists: [],
	};
	const sections = ["songs", "albums", "artists"];
	for (const section of sections) {
		const apiResults = suggestions[section] || [];
		const scrapeResults = scrape[section] || [];
		const apiIds = new Set(apiResults.map((item) => item.id));
		const combined = [...apiResults];
		scrapeResults.forEach((item) => {
			if (!apiIds.has(item.id)) {
				combined.push(item);
			}
		});
		combinedResults[section] = combined;
	}
	return combinedResults;
};
