const fs = require("fs");
const path = require("path");
const levenshtein = require("./levenshtein");

let albumMap = null;
let albumsById = null;
let albumsByName = null;

function loadAlbumMap() {
	if (albumMap) {
		return;
	}

	albumMap = JSON.parse(
		fs.readFileSync(path.join(__dirname, "../albumMap.json"), "utf8")
	);

	albumsById = new Map();
	albumsByName = new Map();

	for (const album of albumMap.albums) {
		albumsById.set(album.id, album);
		albumsByName.set(album.title.toLowerCase(), album);
	}
}

function loadAlbum(id) {
	const albumDataPath = path.join(
		__dirname,
		"../albums",
		id,
		"metadata.json"
	);

	if (!fs.existsSync(albumDataPath)) {
		return null;
	}

	return JSON.parse(fs.readFileSync(albumDataPath, "utf8")).albumData;
}

module.exports = function searchAlbum(query) {
	loadAlbumMap();

	const normalized = String(query).trim().toLowerCase();

	// Numeric ID lookup
	if (/^\d+$/.test(normalized)) {
		const album = loadAlbum(normalized);
		console.log(album);
		return album ? [album] : [];
	}

	// Exact name match
	const exactMatch = albumsByName.get(normalized);
	if (exactMatch) {
		const album = loadAlbum(exactMatch.id);
		console.log(album);
		return album ? [album] : [];
	}

	// Starts-with match
	const startsWithMatch = albumMap.albums.find((album) =>
		album.title.toLowerCase().startsWith(normalized)
	);

	if (startsWithMatch) {
		const album = loadAlbum(startsWithMatch.id);
		console.log(album);
		return album ? [album] : [];
	}

	// Contains match
	const containsMatch = albumMap.albums.find((album) =>
		album.title.toLowerCase().includes(normalized)
	);

	if (containsMatch) {
		const album = loadAlbum(containsMatch.id);
		return album ? [album] : [];
	}

	// Fuzzy match (Levenshtein)
	let closestMatch = null;
	let closestDistance = Infinity;

	for (const album of albumMap.albums) {
		const distance = levenshtein(normalized, album.title.toLowerCase());

		if (distance < closestDistance) {
			closestDistance = distance;
			closestMatch = album;
		}
	}

	if (
		closestMatch &&
		closestDistance <=
			Math.max(2, Math.floor(closestMatch.name.length * 0.2))
	) {
		const album = loadAlbum(closestMatch.id);
		return album ? [album] : [];
	}

	return [];
};
