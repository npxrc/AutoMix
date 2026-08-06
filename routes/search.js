const express = require("express");
const router = express.Router();
const { body, query, param, validationResult } = require("express-validator");
const searchYT = require("../helpers/searchYT");
const searchAM = require("../helpers/searchAM");
const searchArtist = require("../helpers/searchArtist");
const searchAlbum = require("../helpers/searchAlbum");
const processSearchResults = require("../helpers/processSearchResults");
const asyncHandler = require("../middleware/asyncHandler");
const fs = require("fs");

router.post(
	"/searchYT",
	body("q").notEmpty().withMessage("Search query is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		const results = await searchYT(req.body.q, req.headers["user-agent"]);
		fs.writeFileSync(
			"debug/searchYTResults.json",
			JSON.stringify(results, null, 2)
		);
		res.json({ success: true, results });
	})
);

router.post(
	"/searchAM",
	body("q").notEmpty().withMessage("Search query is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		let type = req.body.type || "songs"; // default to songs if type is not provided
		const response = await searchAM(req.body.q, req.headers["user-agent"]);
		fs.writeFileSync(
			"debug/searchAMResponse.json",
			JSON.stringify(response, null, 2)
		);
		if (type === "all") {
			res.json({ success: true, results: response });
		}
		// handle comma separated types
		else if (type.includes(",")) {
			const types = type.replace(" ", "").split(",");
			const results = {};
			for (const t of types) {
				if (response[t]) {
					results[t] = response[t];
				}
			}
			res.json({ success: true, results });
		} else {
			if (response[type]) {
				res.json({ success: true, results: response[type] });
			} else {
				res.status(400).json({
					success: false,
					error: `Invalid type "${type}". Valid types are: ${Object.keys(
						response
					).join(", ")}`,
				});
			}
		}
	})
);

router.post(
	"/artists",
	body("q").notEmpty().withMessage("Search query is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		const response = await searchArtist(
			req.body.q,
			req.headers["user-agent"]
		);
		res.json({ success: true, results: response });
	})
);

router.post(
	"/albums",
	body("q").notEmpty().withMessage("Search query is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		const response = await searchAlbum(
			req.body.q,
			req.headers["user-agent"]
		);
		res.json({ success: true, results: response });
	})
);

router.get(
	"/library",
	asyncHandler(async (req, res) => {
		const startTime = Date.now();
		const includeAllData = req.query.includeAllData === "true"; // Check if includeAllData query parameter is set to true
		console.log("Received /library request");
		try {
			let songMap = fs.readFileSync("songMap.json", "utf-8");
			songMap = JSON.parse(songMap);
			let libraryData = [];
			for (const song of songMap.songs) {
				let id = song.id;
				let metadata = JSON.parse(
					fs.readFileSync(`songs/${id}/metadata.json`, "utf-8")
				);
				if (includeAllData) {
					metadata = {
						...metadata,
						...JSON.parse(
							fs.readFileSync(
								`songs/${id}/analysis.json`,
								"utf-8"
							)
						),
					};
				}
				libraryData.push(metadata);
			}

			libraryData.sort((a, b) => {
				if (a.title && b.title) {
					return a.title.localeCompare(b.title);
				} else if (a.title) {
					return -1; // a has title, b doesn't
				} else if (b.title) {
					return 1; // b has title, a doesn't
				} else {
					return 0; // neither has title
				}
			});
			const endTime = Date.now();
			console.log(
				`Processed /library request in ${endTime - startTime} ms`
			);
			res.json({
				success: true,
				library: libraryData,
				elapsedTimeMs: endTime - startTime,
			});
		} catch (error) {
			console.error("Error in /library:", error);
			res.status(500).json({
				success: false,
				error: "Internal Server Error",
			});
		}
	})
);

// expecting a JSON body like:
// { "songs": ["songId1", "songId2", ...], "albums": ["albumId1", "albumId2", ...], "artists": ["artistId1", "artistId2", ...] }
router.post(
	"/isInLibrary",
	body("songs").optional().isArray().withMessage("Songs must be an array"),
	body("albums").optional().isArray().withMessage("Albums must be an array"),
	body("artists")
		.optional()
		.isArray()
		.withMessage("Artists must be an array"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });

		const songs = req.body.songs || [];
		const albums = req.body.albums || [];
		const artists = req.body.artists || [];
		const songMap = JSON.parse(fs.readFileSync("songMap.json", "utf-8"));
		const albumMap = JSON.parse(fs.readFileSync("albumMap.json", "utf-8"));
		const artistMap = JSON.parse(
			fs.readFileSync("artistMap.json", "utf-8")
		);

		res.json({
			success: true,
			songs: songs
				? songs.map((id) => ({
						id,
						inLibrary: songMap.songs.some((song) => song.id === id),
					}))
				: [],
			albums: albums
				? albums.map((id) => ({
						id,
						inLibrary: albumMap.albums.some(
							(album) => album.id === id
						),
					}))
				: [],
			artists: artists
				? artists.map((id) => ({
						id,
						inLibrary: artistMap.artists.some(
							(artist) => artist.id === id
						),
					}))
				: [],
		});
	})
);

router.get(
	"/songs",
	asyncHandler(async (req, res) => {
		const songMap = JSON.parse(fs.readFileSync("songMap.json", "utf-8"));
		res.json({ success: true, songs: songMap.songs });
	})
);
router.get(
	"/albums",
	asyncHandler(async (req, res) => {
		const albumMap = JSON.parse(fs.readFileSync("albumMap.json", "utf-8"));
		res.json({ success: true, albums: albumMap.albums });
	})
);
module.exports = router;
