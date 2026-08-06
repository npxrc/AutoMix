const fs = require("fs");
const path = require("path");
const levenshtein = require("./levenshtein");
const isId = require("./isId");

let artistMap = null;
let artistsById = null;
let artistsByName = null;

function loadArtistMap() {
	if (artistMap) {
		return;
	}

	artistMap = JSON.parse(
		fs.readFileSync(path.join(__dirname, "../artistMap.json"), "utf8")
	);

	artistsById = new Map();
	artistsByName = new Map();

	for (const artist of artistMap.artists) {
		artistsById.set(artist.id, artist);
		artistsByName.set(artist.name.toLowerCase(), artist);
	}
}

function loadArtist(id) {
	const artistDataPath = path.join(
		__dirname,
		"../artists",
		id,
		"metadata.json"
	);

	if (!fs.existsSync(artistDataPath)) {
		return null;
	}

	return JSON.parse(fs.readFileSync(artistDataPath, "utf8"));
}

module.exports = function searchArtist(query) {
	loadArtistMap();

	const normalized = String(query).trim().toLowerCase();

	// Numeric ID lookup
	if (isId(normalized)) {
		const artist = loadArtist(normalized);
		return artist ? [artist] : [];
	}

	// Exact name match
	const exactMatch = artistsByName.get(normalized);
	if (exactMatch) {
		const artist = loadArtist(exactMatch.id);
		return artist ? [artist] : [];
	}

	// Starts-with match
	const startsWithMatch = artistMap.artists.find((artist) =>
		artist.name.toLowerCase().startsWith(normalized)
	);

	if (startsWithMatch) {
		const artist = loadArtist(startsWithMatch.id);
		return artist ? [artist] : [];
	}

	// Contains match
	const containsMatch = artistMap.artists.find((artist) =>
		artist.name.toLowerCase().includes(normalized)
	);

	if (containsMatch) {
		const artist = loadArtist(containsMatch.id);
		return artist ? [artist] : [];
	}

	// Fuzzy match (Levenshtein)
	let closestMatch = null;
	let closestDistance = Infinity;

	for (const artist of artistMap.artists) {
		const distance = levenshtein(normalized, artist.name.toLowerCase());

		if (distance < closestDistance) {
			closestDistance = distance;
			closestMatch = artist;
		}
	}

	if (
		closestMatch &&
		closestDistance <=
			Math.max(2, Math.floor(closestMatch.name.length * 0.2))
	) {
		const artist = loadArtist(closestMatch.id);
		return artist ? [artist] : [];
	}

	return [];
};
