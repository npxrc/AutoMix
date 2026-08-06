const express = require("express");
const fsPromises = require("fs").promises; // Use async promises for file system
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const { getSmallArt, getFullArt } = require("../helpers/getArtSize");
const { body, validationResult, param } = require("express-validator");
const getUrlFromM3U8 = require("../helpers/getUrlFromM3U8");
const asyncHandler = require("../middleware/asyncHandler");
const fetchAlbumMetadata = require("../helpers/fetchAlbumMetadata");

// Convert Node's callback-based exec into a Promise-based one

const router = express.Router();
// goal:
// migrate from a song-metadata.json file with all the analysis and song info to a format like so:
// /artists/${artistId}/artwork_full.png, /artwork_small.png, /metadata.json, and /signature.png
// /albums/${albumId}/artwork.png and /editorialNotes.json (empty for now), /motionArtTall.mp4 and /motionArt.mp4, and /metadata.json
// /songs/${songId}/artwork.png, /metadata.json, and /analysis.json, /${id}.mp3, and /lyrics.json

router.get(
	"/migrateAudio",
	asyncHandler(async (req, res) => {
		// First migrate songs
		//read song dir and copy the mp3s from /music/${id}.mp3 into /songs/${songId}/${id}.mp3
		const oldDir = path.join(__dirname, "../music");
		const newDir = path.join(__dirname, "../songs");
		const songFiles = await fsPromises.readdir(oldDir);
		for (const songFile of songFiles) {
			if (songFile.endsWith(".mp3")) {
				const songId = path.parse(songFile).name;
				const oldPath = path.join(oldDir, songFile);
				const newPath = path.join(newDir, songId, songFile);
				await fsPromises.mkdir(path.join(newDir, songId), {
					recursive: true,
				});
				await fsPromises.copyFile(oldPath, newPath);
			}
		}
		res.json({
			success: true,
			message: "Audio files migrated successfully",
		});
	})
);

router.get(
	"/migrateLyrics",
	asyncHandler(async (req, res) => {
		// migrate lyrics from /lyrics/${id}.json into /songs/${songId}/lyrics.json
		const oldDir = path.join(__dirname, "../lyrics");
		const newDir = path.join(__dirname, "../songs");
		const lyricsFiles = await fsPromises.readdir(oldDir);
		for (const lyricsFile of lyricsFiles) {
			if (lyricsFile.endsWith(".json")) {
				const songId = path.parse(lyricsFile).name;
				const oldPath = path.join(oldDir, lyricsFile);
				const newPath = path.join(newDir, songId, "lyrics.json");
				await fsPromises.mkdir(path.join(newDir, songId), {
					recursive: true,
				});
				await fsPromises.copyFile(oldPath, newPath);
			}
		}
		res.json({
			success: true,
			message: "Lyrics files migrated successfully",
		});
	})
);

router.get(
	"/migrateArtwork",
	asyncHandler(async (req, res) => {
		// migrate artwork from /songData/${id}/artwork.jpg into /songs/${songId}/artwork.jpg
		const oldDir = path.join(__dirname, "../songData");
		const newDir = path.join(__dirname, "../songs");
		const songDirs = await fsPromises.readdir(oldDir);
		let migratedCount = 0;
		for (const songId of songDirs) {
			const oldPath = path.join(oldDir, songId, "artwork.jpg");

			try {
				await fsPromises.access(oldPath);

				const newSongDir = path.join(newDir, songId);
				const newPath = path.join(newSongDir, "artwork.jpg");

				await fsPromises.mkdir(newSongDir, { recursive: true });
				await fsPromises.copyFile(oldPath, newPath);

				migratedCount++;
				console.debug(`Migrated artwork for ${songId}`);
			} catch {
				// artwork.jpg doesn't exist for this song
			}
		}
		res.json({
			success: true,
			message: `Artwork files migrated successfully (${migratedCount} files)`,
		});
	})
);

router.get(
	"/migrateAnalysis",
	asyncHandler(async (req, res) => {
		// migrate certain parts of the analysis data from /song-metadata.json into /songs/${songId}/analysis.json
		//migrate the following fields: sections, tempo, key, beats, downbeats, beatEnergy, loudness, and transitionCandidates
		const metadataPath = path.join(__dirname, "../song-metadata.json");
		const metadata = JSON.parse(
			await fsPromises.readFile(metadataPath, "utf-8")
		);
		const library = metadata.library;
		let migratedCount = 0;
		for (const song of library) {
			const songId = song.id;
			const analysisData = {
				sections: song.sections,
				tempo: song.tempo,
				key: song.key,
				beats: song.beats,
				downbeats: song.downbeats,
				beatEnergy: song.beatEnergy,
				loudness: song.loudness,
				transitionCandidates: song.transitionCandidates,
			};
			const analysisPath = path.join(
				__dirname,
				"../songs",
				songId,
				"analysis.json"
			);
			await fsPromises.writeFile(
				analysisPath,
				JSON.stringify(analysisData, null, 4)
			);
			migratedCount++;
		}
		res.json({
			success: true,
			message: `Analysis files migrated successfully (${migratedCount} files)`,
		});
	})
);

router.get(
	"/migrateMetadata",
	asyncHandler(async (req, res) => {
		// migrate everything else from /song-metadata.json into /songs/${songId}/metadata.json
		const metadataPath = path.join(__dirname, "../song-metadata.json");
		const metadata = JSON.parse(
			await fsPromises.readFile(metadataPath, "utf-8")
		);
		const library = metadata.library;
		let migratedCount = 0;
		for (const song of library) {
			const songId = song.id;
			let {
				sections,
				tempo,
				key,
				beats,
				downbeats,
				beatEnergy,
				loudness,
				transitionCandidates,
				...rest
			} = song;
			const newPath = path.join(
				__dirname,
				"../songs",
				songId,
				"metadata.json"
			);
			// key changes: audio becomes /songs/${songId}/audio, lyrics becomes /songs/${songId}/lyrics, motion-art becomes /albums/${albumId}/motion-art, and editorial-art becomes /albums/${albumId}/editorial-art with subpaths for each image type
			const albumId = rest.albumId;

			// Ensure album directory exists
			const albumDir = path.join(
				__dirname,
				"../albums",
				albumId.toString()
			);
			await fsPromises.mkdir(albumDir, { recursive: true });

			const newFiles = [];

			for (const file of song.files) {
				switch (file.type) {
					case "audio":
						newFiles.push({
							type: "audio",
							path: `/songs/${songId}/audio`,
						});
						break;

					case "song-art":
						newFiles.push({
							type: "song-art",
							path: `/albums/${albumId}/artwork`,
							url: file.url,
						});
						break;

					case "lyrics":
						newFiles.push({
							type: "lyrics",
							path: `/songs/${songId}/lyrics`,
						});
						break;

					case "motion-art":
						newFiles.push({
							type: "motion-art",
							path: `/albums/${albumId}/motion-art`,
							url: file.path, // old path was actually the remote URL
						});
						break;

					case "editorial-art": {
						const editorial = {};

						for (const [name, url] of Object.entries(file.path)) {
							editorial[name] = {
								url,
								path: `/albums/${albumId}/${name}.jpg`,
							};
						}

						newFiles.push({
							type: "editorial-art",
							path: editorial,
						});
						break;
					}

					default:
						// Preserve any unknown file types
						newFiles.push(file);
				}
			}

			rest.files = newFiles;

			await fsPromises.writeFile(newPath, JSON.stringify(rest, null, 4));
			migratedCount++;
		}
		res.json({
			success: true,
			message: `Metadata files migrated successfully (${migratedCount} files)`,
		});
	})
);

router.get(
	"/createAlbumData",
	asyncHandler(async (req, res) => {
		// 1) read newly created /songs/ dir
		// 2) for each song, read its metadata.json and get the albumId
		// 3) if the /albums/${albumId}/metadata.json file doesn't exist, run the getAlbumData function to get the metadata
		// 4) save the metadata to /albums/${albumId}/metadata.json
		// 5) cache art paths
		const songsDir = path.join(__dirname, "../songs");
		const songDirs = await fsPromises.readdir(songsDir);
		const albumIds = new Set();
		for (const songId of songDirs) {
			const metadataPath = path.join(
				__dirname,
				"../songs",
				songId,
				"metadata.json"
			);
			if (fs.existsSync(metadataPath)) {
				const metadata = JSON.parse(
					await fsPromises.readFile(metadataPath, "utf-8")
				);
				if (albumIds.has(metadata.albumId)) {
					continue;
				}
				let resp = await fetchAlbumMetadata(
					metadata.albumId,
					req.headers["user-agent"]
				);
				if (resp && resp?.success) {
					let albumData = resp.albumData;
					let albumDir = path.join(
						__dirname,
						"../albums",
						metadata.albumId.toString()
					);
					await fsPromises.mkdir(albumDir, { recursive: true });
					await fsPromises.writeFile(
						path.join(albumDir, "metadata.json"),
						JSON.stringify(albumData, null, 4)
					);
					// cache art paths
					const downloadImage = async (url, dest) => {
						const response = await axios.get(url, {
							responseType: "arraybuffer",
							headers: {
								"User-Agent": req.headers["user-agent"],
							},
						});
						await fsPromises.writeFile(dest, response.data);
					};
					if (albumData.smallArt) {
						downloadImage(
							albumData.smallArt,
							path.join(albumDir, "artwork_small.jpg")
						);
					}
					if (albumData.fullArt) {
						downloadImage(
							albumData.fullArt,
							path.join(albumDir, "artwork_full.jpg")
						);
					}

					if (albumData.motionArt?.square) {
						downloadImage(
							albumData.motionArt.square,
							path.join(albumDir, "artwork_motion_square.mp4")
						);
					}

					if (albumData.motionArt?.tall) {
						downloadImage(
							albumData.motionArt.tall,
							path.join(albumDir, "artwork_motion_tall.mp4")
						);
					}

					const { editorialNotes, ...rest } = albumData;
					await fsPromises.writeFile(
						path.join(albumDir, "metadata.json"),
						JSON.stringify(rest, null, 4)
					);
					await fsPromises.writeFile(
						path.join(albumDir, "editorialNotes.json"),
						JSON.stringify(
							{
								editorialNotes: editorialNotes,
							},
							null,
							4
						)
					);
				}
				// last
				albumIds.add(metadata.albumId);

				//timeout between 500ms and 1500ms to avoid rate limiting
				await new Promise((resolve) =>
					setTimeout(resolve, Math.random() * 1000 + 500)
				);
			} else {
				console.warn(`Metadata file not found for song ${songId}`);
			}
		}
		res.json({
			success: true,
			message: `Album data created successfully (${albumIds.size} albums)`,
		});
	})
);

router.get(
	"/migrateArtists",
	asyncHandler(async (req, res) => {
		// literally just copy everything from /artistData to /artists
		// update small, full, and signarture art paths to point to /artists/{id}/file instead of /artistData/{id}/file
		const oldDir = path.join(__dirname, "../artistData");
		const newDir = path.join(__dirname, "../artists");
		const artistFiles = await fsPromises.readdir(oldDir);
		for (const artistId of artistFiles) {
			const oldPath = path.join(oldDir, artistId);
			const newPath = path.join(newDir, artistId);
			await fsPromises.mkdir(newPath, { recursive: true });
			const files = await fsPromises.readdir(oldPath);
			for (const file of files) {
				const oldFilePath = path.join(oldPath, file);
				const newFilePath = path.join(newPath, file);
				if (file === "metadata.json") {
					const metadata = JSON.parse(
						await fsPromises.readFile(oldFilePath, "utf-8")
					);
					metadata.smallArt = `/artists/${artistId}/smallArt.jpg`;
					metadata.fullArt = `/artists/${artistId}/fullArt.jpg`;
					metadata.signature = `/artists/${artistId}/signature.png`;
					await fsPromises.writeFile(
						newFilePath,
						JSON.stringify(metadata, null, 4)
					);
				} else {
					await fsPromises.copyFile(oldFilePath, newFilePath);
				}
			}
		}
		res.json({
			success: true,
			message: `Artist data migrated successfully (${artistFiles.length} files)`,
		});
	})
);

router.get(
	"/updateArtistFilePaths",
	asyncHandler(async (req, res) => {
		const artistsDir = path.join(__dirname, "../artists");
		const artistDirs = await fsPromises.readdir(artistsDir);
		for (const artistId of artistDirs) {
			const metadataPath = path.join(
				artistsDir,
				artistId,
				"metadata.json"
			);
			if (fs.existsSync(metadataPath)) {
				const metadata = JSON.parse(
					await fsPromises.readFile(metadataPath, "utf-8")
				);
				metadata.smallArt = `/artists/${artistId}/artwork_small.png`;
				metadata.fullArt = `/artists/${artistId}/artwork_full.png`;
				if (metadata.signature) {
					metadata.signature = `/artists/${artistId}/signature.png`;
				}
				await fsPromises.writeFile(
					metadataPath,
					JSON.stringify(metadata, null, 4)
				);
			}
		}
		res.json({
			success: true,
			message: `Artist file paths updated successfully (${artistDirs.length} files)`,
		});
	})
);

router.get(
	"/createMaps",
	asyncHandler(async (req, res) => {
		let response = await require("../helpers/createMaps")();
		res.json({
			success: response.success,
			songMap: response.songMap,
			albumMap: response.albumMap,
			artistMap: response.artistMap,
		});
	})
);

router.get(
	"/addLyricsOffset",
	asyncHandler(async (req, res) => {
		const songMapPath = path.join(__dirname, "../songMap.json");
		if (!fs.existsSync(songMapPath)) {
			return res
				.status(404)
				.json({ success: false, message: "songMap.json not found" });
		}
		const songMap = JSON.parse(
			await fsPromises.readFile(songMapPath, "utf-8")
		).songs;
		for (const song of songMap) {
			if (!song.id) {
				console.warn(`Song entry missing id: ${JSON.stringify(song)}`);
				continue;
			}
			const metadataPath = path.join(
				__dirname,
				"../songs",
				song.id,
				"metadata.json"
			);
			if (fs.existsSync(metadataPath)) {
				const metadata = JSON.parse(
					await fsPromises.readFile(metadataPath, "utf-8")
				);
				// update the file where type="lyrics" to also have an offset property of 0
				let lyricsFile = metadata.files.findIndex(
					(file) => file.type === "lyrics"
				);
				if (lyricsFile !== -1) {
					metadata.files[lyricsFile].offset = 0;
					await fsPromises.writeFile(
						metadataPath,
						JSON.stringify(metadata, null, 4)
					);
				} else {
					//create a new lyrics file entry if it doesn't exist
					metadata.files.push({
						type: "lyrics",
						path: `/songs/${song.id}/lyrics`,
						offset: 0,
					});
					await fsPromises.writeFile(
						metadataPath,
						JSON.stringify(metadata, null, 4)
					);
				}
			} else {
				console.warn(`Metadata file not found for song ${song.id}`);
			}
		}
		res.json({
			success: true,
			message: "Lyrics offset added to all songs",
		});
	})
);
module.exports = router;
