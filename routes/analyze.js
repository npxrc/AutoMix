const fs = require("fs");
const fsPromises = require("fs").promises;
const { exec } = require("child_process");
const util = require("util");
const execPromise = util.promisify(exec);
const path = require("path");
const express = require("express");
const router = express.Router();
const { body, validationResult, param } = require("express-validator");
const asyncHandler = require("../middleware/asyncHandler");
const analyzeSong = require("../helpers/analyzeSong");

const pLimit = require("p-limit").default;
const limit = pLimit(4); // Process 4 songs concurrently
router.get(
	"/analyze/all",
	asyncHandler(async (req, res) => {
		res.json({
			success: true,
			message: `Started analyzing all songs. Check server logs.`,
		});

		const songsDir = path.join(__dirname, "../songs");
		const songDirs = await fsPromises.readdir(songsDir);
		const songPaths = [];

		for (const songId of songDirs) {
			const songPath = path.join(songsDir, songId, `${songId}.mp3`);
			if (fs.existsSync(songPath)) {
				songPaths.push({ songId, songPath });
			}
		}

		let thread = 1;

		// Process with concurrency limit
		const promises = songPaths.map(({ songId, songPath }) =>
			limit(async () => {
				const start = Date.now();
				try {
					let currentThread = thread % 4;
					thread++;

					const analysis = await analyzeSong(songPath);

					// Save results
					const analysisPath = path.join(
						songsDir,
						songId,
						"analysis.json"
					);
					await fsPromises.writeFile(
						analysisPath,
						JSON.stringify(analysis, null, 4)
					);
					console.log(
						`${currentThread} - ✅ ${songId} analyzed in ${(Date.now() - start) / 1000}s`
					);
					return { songId, success: true };
				} catch (error) {
					console.error(`❌ ${songId} failed:`, error.message);
					return { songId, success: false, error: error.message };
				}
			})
		);

		const results = await Promise.all(promises);
		const successful = results.filter((r) => r.success);
		console.log(
			`✅ Analyzed ${successful.length}/${songPaths.length} songs`
		);
	})
);

router.get(
	"/analyze/remaining",
	asyncHandler(async (req, res) => {
		let remainingSongsPath = path.join(__dirname, "../filesToAnalyze.json");
		if (!fs.existsSync(remainingSongsPath)) {
			return res.status(404).json({
				success: false,
				error: "No remaining songs to analyze",
			});
		}
		let remainingSongs = JSON.parse(
			fs.readFileSync(remainingSongsPath, "utf8")
		);
		res.json({
			success: true,
			message: `Started analyzing remaining songs. Check server logs.`,
		});
		let successful = [];
		let failed = [];
		let thread = 1;
		for (const song of remainingSongs) {
			const { path, id } = song;
			const start = Date.now();
			await limit(async () => {
				try {
					let currentThread = thread % 4;
					thread++;
					const analysis = await analyzeSong(path);
					successful.push({ id });
					console.log(
						`${currentThread} - ✅ ${songId} analyzed in ${(Date.now() - start) / 1000}s`
					);
				} catch (error) {
					console.error(`❌ ${id} failed:`, error.message);
					failed.push({ id, error: error.message });
				}
			});
		}
		remainingSongs = remainingSongs.filter(
			(song) => !successful.some((s) => s.id === song.id)
		);
		fs.writeFileSync(
			remainingSongsPath,
			JSON.stringify(remainingSongs, null, 4)
		);
		console.log(
			`✅ Analyzed ${successful.length} songs. ${failed.length} failed.`
		);
	})
);

router.get(
	"/analyze/:id",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		const songDir = path.join(__dirname, "../songs", id);
		const songPath = path.join(songDir, `${id}.mp3`);
		const analysisPath = path.join(songDir, "analysis.json");

		if (!fs.existsSync(songDir)) {
			return res.status(404).json({
				success: false,
				error: "Song directory not found",
			});
		}
		if (!fs.existsSync(songPath)) {
			return res.status(404).json({
				success: false,
				error: "Song file not found",
			});
		}

		const analysis = await analyzeSong(songPath);

		return res.status(200).json({
			success: true,
			data: analysis,
		});
	})
);

module.exports = router;
