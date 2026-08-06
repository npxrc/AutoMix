const fs = require("fs");
const path = require("path");
const express = require("express");
const router = express.Router();
const { body, validationResult, param } = require("express-validator");
const asyncHandler = require("../middleware/asyncHandler");
const getArtistMetadata = require("../helpers/getArtistMetadata");

router.get(
	"/artist/:id",
	param("id").notEmpty().withMessage("Artist ID is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		const artistId = req.params.id;
		let raw = req.query.raw === "true"; // Check if includeRaw query parameter is set to true
		try {
			//check if artist is already under their folder /artists/${id}/metadata.json
			const artistsPath = path.join(
				__dirname,
				`../artists/${artistId}/metadata.json`
			);
			if (fs.existsSync(artistsPath) && !raw) {
				const cachedartists = JSON.parse(
					fs.readFileSync(artistsPath, "utf-8")
				);
				let cachedTime = new Date(cachedartists.cachedAt);
				let now = new Date();
				let daysSinceCached =
					(now - cachedTime) / (1000 * 60 * 60 * 24);
				if (daysSinceCached < 7) {
					// If cached within the last 7 days
					console.log(
						"Returning cached artist metadata for id:",
						artistId
					);
					return res.json({
						cached: true,
						success: true,
						metadata: cachedartists,
					});
				}
			}
			// else fetch their metadata

			const artistMetadata = await getArtistMetadata(
				artistId,
				req.headers["user-agent"]
			);
			res.json({
				cached: false,
				success: true,
				metadata: artistMetadata,
			});

			try {
				await fs.promises.writeFile(
					path.join(__dirname, "../debug/artistDiscography.json"),
					JSON.stringify(artistMetadata.raw.scrape, null, 4)
				);
			} catch (error) {
				console.error(
					"error writing debug data for artistDiscography.json:",
					error
				);
			}

			// remove raw data before saving to artist-metadata.json
			delete artistMetadata.raw;

			fs.writeFileSync(
				path.join(__dirname, "../debug/artistMetadata.json"),
				JSON.stringify(artistMetadata, null, 4)
			);

			const artistsDir = path.join(__dirname, `../artists/${artistId}`);
			if (!fs.existsSync(artistsDir)) {
				fs.mkdirSync(artistsDir, { recursive: true });
			}
			fs.writeFileSync(
				path.join(artistsDir, "metadata.json"),
				JSON.stringify(
					{ ...artistMetadata, cachedAt: new Date().toISOString() },
					null,
					4
				)
			);
		} catch (error) {
			console.error("Error in /artistMetadata:", error);
			res.status(500).json({
				success: false,
				error: "Internal Server Error",
			});
		}
	})
);

router.get(
	"/songsByArtist/:artistId",
	param("artistId").notEmpty().withMessage("Artist ID is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty()) {
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		}
		const artistId = req.params.artistId;
		let songLibrary = JSON.parse(
			fs.readFileSync(
				path.join(__dirname, "../song-metadata.json"),
				"utf-8"
			)
		);
		const songsByArtist = songLibrary.library.filter(
			(song) => song.artistId === artistId
		);

		//clean up the songsByArtist array to only include necessary fields
		const cleanedSongs = songsByArtist.map((song) => ({
			id: song.id,
			title: song.title,
			artist: song.artist,
			duration: song.duration,
			files: song.files,
		}));
		res.json({ success: true, songs: cleanedSongs });
	})
);

router.get(
	"/populateArtistMetadata",
	asyncHandler(async (req, res) => {
		try {
			const artistMap = JSON.parse(
				fs.readFileSync(
					path.join(__dirname, "../artistMap.json"),
					"utf-8"
				)
			);
			for (const artist of artistMap.artists) {
				try {
					const artistsPath = path.join(
						__dirname,
						`../artists/${artist.id}/metadata.json`
					);
					const artistMetadata = await getArtistMetadata(
						artist.id,
						req.headers["user-agent"]
					);
					// remove raw data before saving to artist-metadata.json
					delete artistMetadata.raw;

					const artistDir = path.join(
						__dirname,
						"../artists",
						artist.id
					);

					if (!fs.existsSync(artistDir)) {
						fs.mkdirSync(artistDir, { recursive: true });
					}

					fs.writeFileSync(
						artistsPath,
						JSON.stringify(
							{
								...artistMetadata,
								cachedAt: new Date().toISOString(),
							},
							null,
							4
						)
					);
				} catch (err) {
					console.error(
						`Error fetching metadata for artist ${artist.id}:`,
						err
					);
				}
				//pause for random time between 500ms and 1500ms to avoid rate limiting
				await new Promise((resolve) =>
					setTimeout(resolve, Math.random() * 1000 + 500)
				);
			}
			res.json({
				success: true,
				message: "Artist metadata populated successfully",
			});
		} catch (error) {
			console.error("Error in /populateArtistMetadata:", error);
			res.status(500).json({
				success: false,
				error: "Internal Server Error",
			});
		}
	})
);

router.get(
	"/artists",
	asyncHandler(async (req, res) => {
		try {
			const artistMap = JSON.parse(
				fs.readFileSync(
					path.join(__dirname, "../artistMap.json"),
					"utf-8"
				)
			);
			console.log(artistMap);
			let artists = [];
			for (const artist of artistMap.artists) {
				const artistsPath = path.join(
					__dirname,
					`../artists/${artist.id}/metadata.json`
				);
				if (fs.existsSync(artistsPath)) {
					const artists = fs.readFileSync(artistsPath, "utf-8");
					artists.push(JSON.parse(artists));
				}
			}
			res.json({ success: true, artists });
		} catch (error) {
			console.error("Error in /artists:", error);
			res.status(500).json({
				success: false,
				error: "Internal Server Error",
			});
		}
	})
);

module.exports = router;
