const fs = require("fs");
const path = require("path");
const express = require("express");
const router = express.Router();
const { body, validationResult } = require("express-validator");
const asyncHandler = require("../middleware/asyncHandler");
const downloadSong = require("../helpers/downloadSong");
const analyzeSong = require("../helpers/analyzeSong");
const getSongLyrics = require("../helpers/getSongLyrics");
const getSectionsFromLyrics = require("../helpers/getSectionsFromLyrics");
const getPrimaryColors = require("../helpers/getPrimaryColor");
const fixAudio = require("../helpers/fixAudio"); // <-- 1. Import the new helper
const { default: axios } = require("axios");

router.post(
	"/downloadSong",
	body("id").notEmpty().withMessage("Song ID is required"),
	body("metadata").notEmpty().withMessage("Metadata is required"),
	body("metadata.id").notEmpty().withMessage("Metadata ID is required"),
	asyncHandler(async (req, res) => {
		let resSent = false;
		console.log("Received /downloadSong request with id:", req.body.id);
		try {
			if (
				req.body.id == undefined ||
				req.body.metadata == undefined ||
				req.body.metadata.id == undefined
			) {
				return res.status(418).json({
					success: false,
					error: "Missing required parameters: id and metadata.id",
				});
			}

			const startTime = Date.now();
			const result = await downloadSong(
				req.body.id,
				req.body.metadata.id,
				req.headers["user-agent"]
			);
			const downloadEndTime = Date.now();
			console.log(
				`Download completed in ${(downloadEndTime - startTime) / 1000} seconds`
			);
			let downloadDuration = (downloadEndTime - startTime) / 1000;

			// --- 2. AUDIO SANITIZATION PIPELINE ---
			// Fix VBR seek tables & convert to CBR first
			console.log("Fixing audio bitrate and seek table...");
			await fixAudio(result.filePath);
			// --------------------------------------

			fs.writeFileSync(
				path.join(
					__dirname,
					"../",
					"debug",
					`${req.body.metadata.id}_downloadResult.json`
				),
				JSON.stringify(result, null, 2)
			);

			let songMetadata = req.body.metadata;
			fs.writeFileSync(
				path.join(
					__dirname,
					"../",
					"debug",
					`${songMetadata.id}_metadata.json`
				),
				JSON.stringify(songMetadata, null, 2)
			);

			const lyricsData = await getSongLyrics(
				req.body.metadata.id,
				req.headers["user-agent"]
			);

			console.log(
				"/downloadSong is getting primary colors for ",
				songMetadata.title
			);
			console.log(
				"Passing artwork path to getPrimaryColors:",
				songMetadata.artworkPath
			);
			let colors = await getPrimaryColors(songMetadata.artworkUrl);

			fs.writeFileSync(
				path.join(
					__dirname,
					"../",
					"debug",
					`${req.body.metadata.id}_colors.json`
				),
				JSON.stringify(colors, null, 2)
			);
			fs.writeFileSync(
				path.join(
					__dirname,
					"../",
					"songs",
					req.body.metadata.id,
					`lyrics.json`
				),
				JSON.stringify(lyricsData, null, 2)
			);

			let toPush = {
				title: songMetadata.title,
				files: [
					{
						type: "audio",
						path: `/songs/${songMetadata.id}/audio`,
					},
					{
						type: "song-art",
						path: songMetadata.artworkPath,
						url: songMetadata.artworkUrl,
					},
					{
						type: "lyrics",
						path: `/songs/${songMetadata.id}/lyrics`,
						offset: 0,
					},
				],
				artist: songMetadata.artist,
				artistId: songMetadata.artistId,
				album: songMetadata.album,
				albumId: songMetadata.albumId,
				credits: songMetadata.credits,
				releaseDate: songMetadata.releaseDate,
				colors,
				id: songMetadata.id,
			};

			if (songMetadata.motionArtwork) {
				toPush.files.push({
					type: "motion-art",
					path: songMetadata.motionArtwork,
				});
			}
			if (songMetadata.editorialArtwork) {
				toPush.files.push({
					type: "editorial-art",
					path: songMetadata.editorialArtwork,
				});
			}

			await axios.get(
				"http://localhost:3000/refetchSongMetadata/" + songMetadata.id,
				{
					headers: {
						"User-Agent": req.headers["user-agent"],
					},
				}
			);

			let songMapPath = path.join(__dirname, "../songMap.json");
			let songMap = fs.existsSync(songMapPath)
				? JSON.parse(fs.readFileSync(songMapPath, "utf-8"))
				: { songs: [] };

			songMap.songs.push({
				id: songMetadata.id,
				title: songMetadata.title,
				artistId: songMetadata.artistId,
				albumId: songMetadata.albumId,
			});

			fs.writeFileSync(songMapPath, JSON.stringify(songMap, null, 4));

			res.json({
				success: true,
				...result,
				elapsedTime: (Date.now() - startTime) / 1000,
				downloadDuration,
			});
			resSent = true;

			// analyze in the background because it takes like 5 minutes
			let filesToAnalyzePath = path.join(
				__dirname,
				"../",
				"filesToAnalyze.json"
			);
			filesToAnalyze = fs.existsSync(filesToAnalyzePath)
				? JSON.parse(fs.readFileSync(filesToAnalyzePath, "utf-8"))
				: [];

			filesToAnalyze.push({
				path: result.filePath,
				id: req.body.metadata.id,
				error: "Not processed yet",
			});
			try {
				analyzeSong(result.filePath);
				filesToAnalyze = filesToAnalyze.filter(
					(file) => file.id !== req.body.metadata.id
				);
				fs.writeFileSync(
					filesToAnalyzePath,
					JSON.stringify(filesToAnalyze, null, 2)
				);
			} catch (error) {
				console.error("Error in /downloadSong:", error);
				filesToAnalyze[filesToAnalyze.length - 1].error = error.message;
				fs.writeFileSync(
					filesToAnalyzePath,
					JSON.stringify(filesToAnalyze, null, 2)
				);
			}
		} catch (error) {
			console.error("Error in /downloadSong:", error);
			if (!resSent) {
				res.status(500).json({
					success: false,
					error: "Internal Server Error",
				});
				resSent = true;
			}
		}
	})
);

module.exports = router;
