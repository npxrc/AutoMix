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
const getPrimaryColor = require("../helpers/getPrimaryColor");
const fetchAndExtractSongMetadata = require("../helpers/fetchSongMetadata");
const getEditorialArt = require("../helpers/getEditorialArt");
const getUrlFromM3U8 = require("../helpers/getUrlFromM3U8");
const getSongLyrics = require("../helpers/getSongLyrics");
const getSectionsFromLyrics = require("../helpers/getSectionsFromLyrics");
const analyzeSong = require("../helpers/analyzeSong");
const { appleClient } = require("../helpers/httpClient");
const axios = require("axios");

router.get(
	"/fixColors",
	asyncHandler(async (req, res) => {
		console.log("Starting color fix...");
		let map = JSON.parse(
			fs.readFileSync(
				path.join(__dirname, "../", "songMap.json"),
				"utf-8"
			)
		);
		let updated = 0;
		let failed = [];
		for (let song of map.songs) {
			try {
				console.log(song);
				const songPath = path.join(__dirname, "../", "songs", song.id);
				const songMetadata = JSON.parse(
					fs.readFileSync(
						path.join(songPath, "metadata.json"),
						"utf-8"
					)
				);
				console.log(
					"/fixColors is getting primary colors for",
					songMetadata.title
				);
				console.log(
					"Passing artwork path to getPrimaryColors:",
					path.join(songPath, "artwork.jpg")
				);
				let colors = await getPrimaryColor(
					path.join(songPath, "artwork_small.png")
				);
				songMetadata.colors = colors;

				fs.writeFileSync(
					path.join(songPath, "metadata.json"),
					JSON.stringify(songMetadata, null, 4)
				);
				updated++;
			} catch (error) {
				console.error(
					`Error updating colors for ${song.title}:`,
					error
				);
				failed.push({
					id: song.id,
					title: song.title,
					error: error.message,
				});
			}
		}
		console.log(`Color fix complete. Updated ${updated} songs.`);
		res.json({
			success: true,
			updated,
			failed: failed.length,
			failures: failed,
		});
	})
);
router.get(
	"/changeSongId",
	body("newId").notEmpty().withMessage("New ID is required"),
	body("oldId").notEmpty().withMessage("Old ID is required"),
	asyncHandler(async (req, res) => {
		try {
			const { oldId, newId } = req.query;
			const library = JSON.parse(
				fs.readFileSync("song-metadata.json", "utf8")
			);
			const songIndex = library.library.findIndex(
				(song) => song.id === oldId
			);

			//change the song id in song-metadata.json
			if (songIndex === -1) {
				return res
					.status(404)
					.json({ success: false, error: "Song not found" });
			}
			library.library[songIndex].id = newId;

			//change lyrics file name
			const oldLyricsPath = path.join(
				__dirname,
				"lyrics",
				`${oldId}.json`
			);
			const newLyricsPath = path.join(
				__dirname,
				"lyrics",
				`${newId}.json`
			);
			fs.renameSync(oldLyricsPath, newLyricsPath);
			library.library[songIndex].files.find(
				(f) => f.type === "lyrics"
			).path = `/lyrics/${newId}.json`;

			//change mp3 file name
			const oldMp3Path = path.join(__dirname, "music", `${oldId}.mp3`);
			const newMp3Path = path.join(__dirname, "music", `${newId}.mp3`);
			fs.renameSync(oldMp3Path, newMp3Path);
			library.library[songIndex].files.find(
				(f) => f.type === "audio"
			).path = `/music/${newId}.mp3`;

			//change song-art file name
			const song = library.library.find((song) => song.id === newId);
			let songArtFile = song.files.find((f) => f.type === "song-art");
			if (songArtFile) {
				const oldSongArtPath = path.join(__dirname, songArtFile.path);
				const newSongArtPath = path.join(
					__dirname,
					"songData",
					newId,
					"artwork.jpg"
				);
				//create dir
				fs.mkdirSync(path.join(__dirname, "songData", newId), {
					recursive: true,
				});
				fs.renameSync(oldSongArtPath, newSongArtPath);
				//delete old folder and art
				fs.rmdirSync(path.join(__dirname, "songData", oldId), {
					recursive: true,
				});
				//update path in song-metadata.json
				library.library[songIndex].files.find(
					(f) => f.type === "song-art"
				).path = `/songData/${newId}/artwork.jpg`;
			}

			fs.writeFileSync(
				"song-metadata.json",
				JSON.stringify(library, null, 4)
			);

			// nice to haves
			fetchAndExtractSongMetadata(newId, req.headers["user-agent"])
				.then((response) => {})
				.catch((err) => {
					console.error(
						`Failed to fetch metadata for newId ${newId}:`,
						err
					);
				});
			res.json({
				success: true,
				message: `Changed song id from ${oldId} to ${newId}`,
			});
		} catch (error) {
			console.error("Error in /changeSongId:", error);
			res.status(500).json({
				success: false,
				error: "Internal Server Error",
			});
		}
	})
);

router.get(
	"/refetchSongMetadata/:id",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		let ua = req.headers["user-agent"];
		const songDirPath = path.join(__dirname, "../", "songs", id);
		const metadata = await fetchAndExtractSongMetadata(id, ua);
		const lyricsData = await getSongLyrics(id, ua);
		await fsPromises.writeFile(
			path.join(songDirPath, "lyrics.json"),
			JSON.stringify(lyricsData, null, 4)
		);

		const toReturn = {
			title: metadata.title,
			files: [
				{
					type: "song-art",
					path: "/songs/" + id + "/artwork",
				},
				{
					type: "audio",
					path: "/songs/" + id + "/audio",
				},
				{
					path: "/songs/" + id + "/lyrics",
					type: "lyrics",
					offset: 0,
				},
			],
			artist: metadata.artist,
			album: metadata.album,
			albumId: metadata.albumId,
			credits: metadata.credits,
			releaseDate: metadata.releaseDate,
			colors: [],
			id: id,
			artistId: metadata.artistId,
		};

		const mAndE = await getEditorialArt(toReturn.albumId);
		if (mAndE.motionArtworkAvailable) {
			let url = await getUrlFromM3U8(
				mAndE.resources.motionArtwork.square,
				ua
			);
			//cache
			let response = await appleClient.get(url, {
				responseType: "arraybuffer",
			});
			//save to /albums/${albumId}/artwork_motion_square.mp4
			await fsPromises.mkdir(
				path.join(__dirname, "../albums", metadata.albumId),
				{ recursive: true }
			);
			await fsPromises.writeFile(
				path.join(
					__dirname,
					"../albums",
					metadata.albumId,
					"artwork_motion_square.mp4"
				),
				response.data
			);
			toReturn.files.push({
				type: "motion-art",
				path: `/albums/${metadata.albumId}/motion-art`,
				url,
			});
		}
		if (mAndE.editorialArtworkAvailable) {
			toReturn.files.push({
				type: "editorial-art",
				path: mAndE.resources.editorialArtwork,
			});
		}

		const colors = await getPrimaryColor(
			path.join(songDirPath, "artwork.png")
		);
		toReturn.colors = colors;

		// Save metadata to /songs/${id}/metadata.json
		await fsPromises.writeFile(
			path.join(songDirPath, "metadata.json"),
			JSON.stringify(toReturn, null, 4)
		);

		res.json({
			success: true,
			metadata: toReturn,
		});
	})
);

router.get(
	"/refetchAllMetadata",
	asyncHandler(async (req, res) => {
		console.log("Starting metadata refresh...");
		let songData = fs.readdirSync(path.join(__dirname, "../songs"));
		let completed = 0;
		let elapsed = 0;
		let successful = [];
		let failed = [];
		try {
			for (let song of songData) {
				try {
					let startOfSong = Date.now();
					await axios.get(
						"http://localhost:3000/refetchSongMetadata/" + song,
						{
							headers: {
								"User-Agent": req.headers["user-agent"],
							},
						}
					);
					let endOfSong = Date.now();
					completed++;

					let durationS = (endOfSong - startOfSong) / 1000;
					elapsed += durationS;
					console.log(
						`Refetched metadata for ${song} (${completed}/${songData.length}) (${durationS.toFixed(2)}s)`
					);
					successful.push({ song: song, duration: durationS });
					await new Promise((resolve) =>
						setTimeout(resolve, Math.random() * 1000 + 500)
					);
				} catch (error) {
					console.error(
						`Failed to refetch metadata for ${song}:`,
						error.message
					);
					failed.push({ song: song, error: error.message });
				}
			}
		} catch (error) {
			console.error("Error in /refetchMetadata:", error);
			res.status(500).json({
				success: false,
				error: "Internal Server Error",
			});
		}
		res.json({
			success: true,
			message: `Refetched metadata for ${completed} songs in ${elapsed.toFixed(2)} seconds`,
			avgTime: (elapsed / completed).toFixed(2),
			elapsed,
			completed,
			total: songData.length,
		});
	})
);

router.get(
	"/fixSongArtMetadataPath",
	asyncHandler(async (req, res) => {
		const songs = fs.readdirSync(path.join(__dirname, "../songs"));
		let totalSongs = songs.length;
		let updatedCount = 0;
		for (const songId of songs) {
			try {
				const metadataPath = path.join(
					__dirname,
					"../songs",
					songId,
					"metadata.json"
				);
				const metadata = JSON.parse(
					fs.readFileSync(metadataPath, "utf-8")
				);
				const songArtFile = metadata.files.find(
					(f) => f.type === "song-art"
				);
				songArtFile.path = `/songs/${songId}/artwork`;
				fs.writeFileSync(
					metadataPath,
					JSON.stringify(metadata, null, 4)
				);
				updatedCount++;
			} catch (error) {
				console.error(
					`Failed to update metadata for song ID ${songId}:`,
					error.message
				);
			}
		}
		res.json({ success: true, updatedCount, totalSongs });
	})
);

router.get(
	"/fixSongAudioPath",
	asyncHandler(async (req, res) => {
		const songs = fs.readdirSync(path.join(__dirname, "../songs"));
		let totalSongs = songs.length;
		let updatedCount = 0;
		for (const songId of songs) {
			try {
				const metadataPath = path.join(
					__dirname,
					"../songs",
					songId,
					"metadata.json"
				);
				const metadata = JSON.parse(
					fs.readFileSync(metadataPath, "utf-8")
				);
				if (metadata.files.find((f) => f.type === "audio")) {
					metadata.files.find((f) => f.type === "audio").path =
						`/songs/${songId}/audio`;
				} else {
					metadata.files.push({
						type: "audio",
						path: `/songs/${songId}/audio`,
					});
				}
				fs.writeFileSync(
					metadataPath,
					JSON.stringify(metadata, null, 4)
				);
				updatedCount++;
			} catch (error) {
				console.error(
					`Failed to update metadata for song ID ${songId}:`,
					error.message
				);
			}
		}
		res.json({ success: true, updatedCount, totalSongs });
	})
);

router.get(
	"/fixAudio",
	asyncHandler(async (req, res) => {
		const startTime = Date.now();
		const musicDir = path.join(__dirname, "../", "music");

		// 1. Asynchronously read directory and filter for MP3s in one step
		const allFiles = await fsPromises.readdir(musicDir);
		const songs = allFiles.filter(
			(file) => file.endsWith(".mp3") && !file.startsWith("temp_")
		);

		const results = [];

		for (const song of songs) {
			const inputPath = path.join(musicDir, song);
			const tempPath = path.join(musicDir, `temp_${song}`);

			try {
				console.log(`Starting conversion for: ${song}...`);

				// 2. Run ffmpeg with async/await
				// We wrap paths in quotes to handle filenames with spaces
				await execPromise(
					`ffmpeg -y -i "${inputPath}" -codec:a libmp3lame -b:a 192k -vn -ar 44100 "${tempPath}"`
				);

				// 3. If conversion succeeded, replace the original file with the fixed one
				await fsPromises.rename(tempPath, inputPath);

				console.log(`Successfully fixed: ${song}`);
				results.push({ song, status: "fixed" });
			} catch (error) {
				console.error(`Failed to fix ${song}:`, error.message);

				// Clean up the temp file if ffmpeg failed halfway through
				try {
					await fsPromises.unlink(tempPath);
				} catch (cleanupError) {
					// Ignore error if temp file didn't exist
				}

				results.push({ song, status: "error", error: error.message });
			}
		}

		const endTime = Date.now();
		const duration = ((endTime - startTime) / 1000).toFixed(2);

		// Return a nice summary JSON response to your browser
		res.status(200).json({
			message: "Audio batch processing complete",
			processedCount: results.length,
			duration,
			failedCount: results.filter((r) => r.status === "error").length,
			results,
		});
	})
);

router.get(
	"/delete/:id",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		// delete the /songs/${id} folder and all its contents
		const songFolderPath = path.join(__dirname, "../songs", id);
		let canDeleteFolder = false;
		let canRemoveFromMap = false;
		if (fs.existsSync(songFolderPath)) {
			canDeleteFolder = true;
		}
		const songMapPath = path.join(__dirname, "../songMap.json");
		if (fs.existsSync(songMapPath)) {
			const songMap = JSON.parse(fs.readFileSync(songMapPath, "utf-8"));

			if (songMap && Array.isArray(songMap.songs)) {
				const song = songMap.songs.find((s) => s.id === id);

				if (song) {
					canRemoveFromMap = true;
				}
			}
		}
		if (canDeleteFolder && canRemoveFromMap) {
			fs.rmdirSync(songFolderPath, { recursive: true });
			const songMap = JSON.parse(fs.readFileSync(songMapPath, "utf-8"));
			songMap.songs = songMap.songs.filter((s) => s.id !== id);
			fs.mkdirSync(path.dirname(songMapPath), { recursive: true });
			fs.writeFileSync(songMapPath, JSON.stringify(songMap, null, 4));
			return res.json({
				success: true,
				message: `Deleted ${songName} with id ${id}`,
			});
		} else {
			return res.status(404).json({
				success: false,
				message: `Song with id ${id} not found or cannot be deleted; ${canDeleteFolder ? "" : "song folder does not exist; "}${canRemoveFromMap ? "" : "song not found in songMap.json"}`,
			});
		}
	})
);

module.exports = router;
