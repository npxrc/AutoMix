const fs = require("fs");
const path = require("path");
const express = require("express");
const router = express.Router();
const { body, validationResult, param } = require("express-validator");
const asyncHandler = require("../middleware/asyncHandler");
const getEditorialArt = require("../helpers/getEditorialArt");
const getUrlFromM3U8 = require("../helpers/getUrlFromM3U8");
const axios = require("axios");
const fetchSongMetadata = require("../helpers/fetchSongMetadata");
const isId = require("../helpers/isId");

router.get(
	"/songs/:id/lyrics",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const songDir = path.join(__dirname, "../songs", id);
		const lyricsPath = path.join(songDir, "lyrics.json");

		if (!fs.existsSync(lyricsPath)) {
			return res.status(404).json({
				success: false,
				error: "Lyrics file not found",
			});
		}

		const lyrics = JSON.parse(
			await fs.promises.readFile(lyricsPath, "utf-8")
		);

		return res.status(200).json(lyrics);
	})
);

router.post(
	"/songs/:id/lyrics/offset",
	body("offset")
		.notEmpty()
		.withMessage("Offset is required")
		.isNumeric()
		.withMessage("Offset must be a number"),
	asyncHandler(async (req, res) => {
		let id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}
		const songDir = path.join(__dirname, "../songs", id);
		const metadataPath = path.join(songDir, "metadata.json");
		if (!fs.existsSync(metadataPath)) {
			return res.status(404).json({
				success: false,
				error: "Metadata file not found",
			});
		}
		const metadata = JSON.parse(
			await fs.promises.readFile(metadataPath, "utf-8")
		);
		let lyricsFileIndex = metadata.files.findIndex(
			(f) => f.type === "lyrics"
		);
		if (lyricsFileIndex === -1) {
			// make one
			metadata.files.push({
				type: "lyrics",
				path: "/songs/" + id + "/lyrics",
				offset: req.body.offset,
			});
		} else {
			metadata.files[lyricsFileIndex].offset = req.body.offset;
		}
		fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 4));
		res.status(200).json({
			success: true,
			message:
				"Successfully set offset of song with ID " +
				id +
				" to " +
				req.body.offset +
				".",
		});
	})
);

router.get(
	"/songs/:id/artwork/:type",
	param("id").notEmpty().withMessage("Song ID is required"),
	param("type").notEmpty().withMessage("Artwork type is required"),
	asyncHandler(async (req, res) => {
		const start = Date.now();
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const type = req.params.type;
		const songDir = path.join(__dirname, "../songs", id);
		const artworkPath = path.join(songDir, `artwork.png`);
		const artworkTypePath = path.join(songDir, `artwork_${type}.png`);
		if (fs.existsSync(artworkPath)) {
			// if type is small send a scaled version at 200x200, otherwise send the file itself
			if (artworkTypePath && fs.existsSync(artworkTypePath)) {
				return res.sendFile(artworkTypePath);
			}
			const sharp = require("sharp");
			if (type === "small") {
				const smallArtworkPath = path.join(
					songDir,
					`artwork_small.png`
				);
				await sharp(artworkPath)
					.resize(200, 200)
					.toFile(smallArtworkPath);
				res.sendFile(smallArtworkPath);
			} else {
				await sharp(artworkPath).toFile(artworkTypePath);
				res.sendFile(artworkTypePath);
			}
			console.log(
				`[${Date.now() - start}ms] Served cached artwork for song ${id}, type ${type}`
			);
			return;
		} else {
			return res.status(404).json({
				success: false,
				error: "Artwork not found",
			});
		}
	})
);

router.get(
	"/songs/:id/analysis",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const songDir = path.join(__dirname, "../songs", id);
		const analysisPath = path.join(songDir, "analysis.json");

		if (!fs.existsSync(analysisPath)) {
			return res.status(404).json({
				success: false,
				error: "Analysis file not found",
			});
		}

		const analysis = JSON.parse(
			await fs.promises.readFile(analysisPath, "utf-8")
		);

		return res.status(200).json({
			success: true,
			data: analysis,
		});
	})
);

router.get(
	"/songs/:id/metadata",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}
		try {
			const songDir = path.join(__dirname, "../songs", id);
			// if it exists, read the metadata.json file
			if (fs.existsSync(path.join(songDir, "metadata.json"))) {
				const metadataPath = path.join(songDir, "metadata.json");
				const metadataRaw = await fs.promises.readFile(
					metadataPath,
					"utf-8"
				);
				const metadata = JSON.parse(metadataRaw);
				return res.status(200).json({
					success: true,
					data: metadata,
				});
			} else {
				// fetch it
				const metadata = await fetchSongMetadata(
					id,
					req.headers["user-agent"]
				);
				// save it to metadata.json
				await fs.promises.mkdir(songDir, { recursive: true });
				await fs.promises.writeFile(
					path.join(songDir, "metadata.json"),
					JSON.stringify(metadata, null, 2)
				);
				return res.status(200).json({
					success: true,
					...metadata,
				});
			}
		} catch (error) {
			return res.status(404).json({
				success: false,
				error: error.message,
			});
		}
	})
);

router.get(
	"/songs/:id/motion-art/:type",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		// first get album id
		// then fetch the motion art from the album
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const type = req.params.type || "square"; // default to square if not provided
		if (!["square", "tall", "square1x1", "video3x4"].includes(type)) {
			return res.status(400).json({
				success: false,
				error: "Invalid motion art type",
			});
		}
		const songDir = path.join(__dirname, "../songs", id);
		const metadataPath = path.join(songDir, "metadata.json");
		console.log(`path to metadata: ${metadataPath}`);
		if (!fs.existsSync(metadataPath)) {
			return res.status(404).json({
				success: false,
				error: "Metadata file not found",
			});
		}
		const metadata = JSON.parse(
			await fs.promises.readFile(metadataPath, "utf-8")
		);
		const albumId = metadata.albumId;
		// read mp4 if it exists
		const motionArtPath = path.join(
			__dirname,
			"../",
			"albums",
			albumId,
			`artwork_motion_${type}.mp4`
		);
		if (fs.existsSync(motionArtPath)) {
			console.log(`Serving cached motion art from ${motionArtPath}`);
			return res.sendFile(motionArtPath);
		} else {
			// fetch it
			console.log(
				`Fetching motion art for album ${albumId} of type ${type}`
			);
			let resp = await getEditorialArt(
				albumId,
				req.headers["user-agent"]
			);
			console.log("Editorial art response:", resp);
			if (resp.motionArtworkAvailable) {
				console.log(
					`Motion art available for album ${albumId}, type ${type}`
				);
				const url = await getUrlFromM3U8(
					resp.resources.motionArtwork[type]
				);
				console.log(`Fetched motion art URL: ${url}`);
				const response = await axios.get(url, {
					responseType: "arraybuffer",
				});
				await fs.promises.writeFile(motionArtPath, response.data);
				console.log(`Saved motion art to ${motionArtPath}`);
				return res.sendFile(motionArtPath);
			}
		}
		return res.status(404).json({
			success: false,
			error: "Motion art not found",
		});
	})
);

router.get(
	"/songs/:id/isInLibrary",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const songDir = path.join(__dirname, "../songs", id);
		if (!fs.existsSync(songDir)) {
			return res.status(404).json({
				isInLibrary: false,
			});
		} else {
			return res.status(200).json({
				isInLibrary: true,
			});
		}
	})
);

router.get(
	"/songs/:id/allData",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const songDir = path.join(__dirname, "../songs", id);
		if (!fs.existsSync(songDir)) {
			return res.status(404).json({
				success: false,
				error: "Song not found in library",
			});
		}
		const metadata = JSON.parse(
			await fs.promises.readFile(
				path.join(songDir, "metadata.json"),
				"utf-8"
			)
		);
		const analysis = JSON.parse(
			await fs.promises.readFile(
				path.join(songDir, "analysis.json"),
				"utf-8"
			)
		);

		return res.status(200).json({
			success: true,
			data: {
				...metadata,
				...analysis,
			},
		});
	})
);

module.exports = router;
