const express = require("express");
const path = require("path");
const app = express();
const axios = require("axios");
const cheerio = require("cheerio");
const fs = require("fs");

const searchYT = require("./helpers/searchYT");
const downloadSong = require("./helpers/downloadSong");
const searchAM = require("./helpers/searchAM");
const processSearchResults = require("./helpers/processSearchResults");
const fetchSongMetadata = require("./helpers/fetchSongMetadata");
const getEditorialArt = require("./helpers/getEditorialArt");
const getUrlFromM3U8 = require("./helpers/getUrlFromM3U8");
const getSongLyrics = require("./helpers/getSongLyrics");
const getPrimaryColors = require("./helpers/getPrimaryColor");
const getArtistMetadata = require("./helpers/getArtistMetadata");
const analyzeSong = require("./helpers/analyzeSong");
const getSectionsFromLyrics = require("./helpers/getSectionsFromLyrics");
const getAlbumIdFromSongId = require("./helpers/getAlbumIdFromSongId");
const createMaps = require("./helpers/createMaps");

require("dotenv").config();

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/music", express.static(path.join(__dirname, "music"))); // serve audio directly
app.use("/lyrics", express.static(path.join(__dirname, "lyrics"))); // serve lyrics json if needed
app.use("/songData", express.static(path.join(__dirname, "songData")));
app.use("/artistData", express.static(path.join(__dirname, "artistData"))); // serve artist data

// import routes
const routesDir = path.join(__dirname, "routes");
const routeFiles = fs
	.readdirSync(routesDir)
	.filter((file) => file.endsWith(".js"));
const routes = routeFiles.map((file) => require(path.join(routesDir, file)));

// use routes
routes.forEach((route) => {
	app.use(route);
});

app.post("/fetchMetadata", async (req, res) => {
	console.log("Received /fetchMetadata request with id:", req.body.id);
	try {
		const id = req.body.id;
		const raw = req.body.raw || false; // default to false if not provided
		// check if metadata is already cached
		const library = JSON.parse(
			fs.readFileSync("song-metadata.json", "utf-8")
		);
		const cachedMetadata = library.library.find((song) => song.id === id);
		if (cachedMetadata && !raw) {
			console.log("Returning cached metadata for id:", id);
			return res.json({
				cached: true,
				success: true,
				metadata: cachedMetadata,
			});
		}
		const metadata = await fetchSongMetadata(id, req.headers["user-agent"]);
		console.log("Fetched metadata, writing to debug/metadata.json");
		fs.writeFileSync(
			"debug/metadata.json",
			JSON.stringify(metadata, null, 4)
		);

		console.log("Fetching editorial art for albumId:", metadata.albumId);
		let responsedata = await getEditorialArt(
			metadata.albumId,
			req.headers["user-agent"]
		);
		let toReturn = {
			cached: false,
			success: true,
			metadata: {
				...metadata,
			},
		};
		console.log(
			"Motion artwork available:",
			responsedata.motionArtworkAvailable
		);
		if (responsedata.motionArtworkAvailable) {
			let motionArtUrl = await getUrlFromM3U8(
				responsedata.resources.motionArtwork.square,
				req.headers["user-agent"]
			);
			toReturn.metadata.motionArtwork = motionArtUrl;
		}
		console.log(
			"Editorial artwork available:",
			responsedata.editorialArtworkAvailable
		);
		if (responsedata.editorialArtworkAvailable) {
			toReturn.metadata.editorialArtwork =
				responsedata.resources.editorialArtwork;
		}
		console.log("Returning metadata response:", toReturn);
		res.json(toReturn);
	} catch (error) {
		console.error("Error in /fetchMetadata:", error);
		res.status(500).json({
			success: false,
			error: "Internal Server Error",
		});
	}
});

app.get("/fetchMetadata/:id", async (req, res) => {
	console.log("Received /fetchMetadata request with id:", req.params.id);
	try {
		const id = req.params.id;
		const raw = req.query.raw || false; // default to false if not provided
		// check if metadata is already cached
		const library = JSON.parse(
			fs.readFileSync("song-metadata.json", "utf-8")
		);
		const cachedMetadata = library.library.find((song) => song.id === id);
		if (cachedMetadata && !raw) {
			console.log("Returning cached metadata for id:", id);
			return res.json({
				cached: true,
				success: true,
				metadata: cachedMetadata,
			});
		}
		const metadata = await fetchSongMetadata(id, req.headers["user-agent"]);
		fs.writeFileSync(
			"debug/metadata.json",
			JSON.stringify(metadata, null, 4)
		);

		let responsedata = await getEditorialArt(id, req.headers["user-agent"]);
		let toReturn = {
			cached: false,
			success: true,
			metadata: {
				...metadata,
			},
		};
		if (responsedata.motionArtworkAvailable) {
			let motionArtUrl = await getUrlFromM3U8(
				responsedata.resources.motionArtwork.square,
				req.headers["user-agent"]
			);
			toReturn.metadata.motionArtwork = motionArtUrl;
		}
		if (responsedata.editorialArtworkAvailable) {
			toReturn.metadata.editorialArtwork = responsedata.editorialArtwork;
		}
		res.json(toReturn);
	} catch (error) {
		console.error("Error in /fetchMetadata:", error);
		res.status(500).json({
			success: false,
			error: "Internal Server Error",
		});
	}
});

app.get("/videoFromM3U8", async (req, res) => {
	console.log("Received /videoFromM3U8 request with url:", req.query.url);
	const url = req.query.url;
	res.json({ url: await getUrlFromM3U8(url, req.headers["user-agent"]) });
});

app.get("/motionArt", async (req, res) => {
	console.log("Received /motionArt request with id:", req.query.id);
	const id = req.query.id;
	const type = req.query.type || "square"; // default to square if not provided

	let responsedata = await getEditorialArt(id, req.headers["user-agent"]);
	if (!responsedata.motionArtworkAvailable) {
		// try to get an album id because user provided a song id instead of an album id
		let albumId = await getAlbumIdFromSongId(id, req.headers["user-agent"]);
		if (!albumId) {
			console.log("Could not get album id from song id:", id);
			return res.status(404).json({
				success: false,
				error: "Motion artwork not available",
			});
		}
		responsedata = await getEditorialArt(
			albumId,
			req.headers["user-agent"]
		);
		if (!responsedata.motionArtworkAvailable) {
			return res.status(404).json({
				success: false,
				error: "Motion artwork not available",
			});
		}
		let motionArtUrl = await getUrlFromM3U8(
			responsedata.resources.motionArtwork[type],
			req.headers["user-agent"]
		);
		return res.json({ url: motionArtUrl });
	}
	let motionArtUrl = await getUrlFromM3U8(
		responsedata.resources.motionArtwork[type],
		req.headers["user-agent"]
	);
	res.json({ url: motionArtUrl });
});

app.get("/artist/:id", async (req, res) => {
	const artistId = req.params.id;
	let raw = req.query.raw === "true"; // Check if includeRaw query parameter is set to true
	try {
		// Check if artist metadata is already cached
		const artistLibrary = JSON.parse(
			fs.readFileSync("artist-metadata.json", "utf-8")
		);
		const cachedArtistMetadata = artistLibrary.artists.find(
			(artist) => artist.id === artistId
		);
		if (cachedArtistMetadata && !raw) {
			let cachedTime = new Date(cachedArtistMetadata.cachedAt);
			let now = new Date();
			let daysSinceCached = (now - cachedTime) / (1000 * 60 * 60 * 24);
			if (daysSinceCached < 7) {
				// If cached within the last 7 days
				console.log(
					"Returning cached artist metadata for id:",
					artistId
				);
				return res.json({
					cached: true,
					success: true,
					metadata: cachedArtistMetadata,
				});
			}
		}
		const artistMetadata = await getArtistMetadata(
			artistId,
			req.headers["user-agent"]
		);
		res.json({ cached: false, success: true, metadata: artistMetadata });

		// remove raw data before saving to artist-metadata.json
		delete artistMetadata.raw;

		fs.writeFileSync(
			"debug/artistMetadata.json",
			JSON.stringify(artistMetadata, null, 4)
		);
		// Remove old entry if it exists
		artistLibrary.artists = artistLibrary.artists.filter(
			(artist) => artist.id !== artistId
		);
		artistLibrary.artists.push({
			...artistMetadata,
			cachedAt: new Date().toISOString(),
		});
		fs.writeFileSync(
			"artist-metadata.json",
			JSON.stringify(artistLibrary, null, 4)
		);
	} catch (error) {
		console.error("Error in /artistMetadata:", error);
		res.status(500).json({
			success: false,
			error: "Internal Server Error",
		});
	}
});
function shuffleArray(array) {
	for (let i = array.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[array[i], array[j]] = [array[j], array[i]];
	}
}

app.get("/testRefetchOneSong", async (req, res) => {
	// pick a random song for testing the color fix and metadata refetch
	const library = JSON.parse(fs.readFileSync("song-metadata.json", "utf8"));
	const randomSong =
		library.library[Math.floor(Math.random() * library.library.length)];
	console.log(
		`Testing refetch for song: ${randomSong.title} (${randomSong.id})`
	);
	const metadata = await fetchSongMetadata(
		randomSong.id,
		req.headers["user-agent"]
	);
	const colors = await getPrimaryColors(
		path.join(
			__dirname,
			randomSong.files.find((f) => f.type === "song-art").path
		)
	);
	res.json({
		success: true,
		song: randomSong,
		fetchedMetadata: metadata,
		fetchedColors: colors,
	});
});

app.get("/analysis/:id", async (req, res) => {
	console.log("Received /analysis request with id:", req.params.id);
	const id = req.params.id;
	const library = JSON.parse(fs.readFileSync("song-metadata.json", "utf-8"));
	const song = library.library.find((song) => song.id === id);
	const songFilePath = path.join(
		__dirname,
		song.files.find((f) => f.type === "audio").path
	);

	try {
		const analysis = await analyzeSong(songFilePath);
		fs.writeFileSync(
			`debug/lastSongAnalysis.json`,
			JSON.stringify(analysis, null, 4)
		);
		res.json(analysis);
	} catch (error) {
		console.error("Error in /analysis:", error);
		res.status(500).json({
			success: false,
			error: "Internal Server Error",
		});
	}
});

app.use("/songs", express.static(path.join(__dirname, "songs")));
app.use("/artists", express.static(path.join(__dirname, "artists")));
app.use("/albums", express.static(path.join(__dirname, "albums")));

const errorHandler = require("./middleware/errorHandler");
app.use(errorHandler);

let filesToAnalyzePath = path.join(__dirname, "filesToAnalyze.json");
if (!fs.existsSync(filesToAnalyzePath)) {
	fs.writeFileSync(filesToAnalyzePath, JSON.stringify([]));
}
let filesToAnalyze = JSON.parse(fs.readFileSync(filesToAnalyzePath, "utf-8"));
console.clear();
if (filesToAnalyze.length > 0) {
	console.info(
		`There are ${filesToAnalyze.length} files pending analysis. You can analyze them by visiting /analyzeRemainingFiles`
	);
}

app.listen(3000, () => {
	console.log(`Server running on http://localhost:3000`);
	createMaps()
});
