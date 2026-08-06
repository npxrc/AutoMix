const fs = require("fs");
const path = require("path");
const express = require("express");
const router = express.Router();
const { body, validationResult, param } = require("express-validator");
const asyncHandler = require("../middleware/asyncHandler");
const getEditorialArt = require("../helpers/getEditorialArt");
const getUrlFromM3U8 = require("../helpers/getUrlFromM3U8");
const axios = require("axios");
const cheerio = require("cheerio");
const getProtectedUrl = require("../helpers/getProtectedUrl");
const { getSmallArt, getFullArt } = require("../helpers/getArtSize");
const fetchAlbumMetadata = require("../helpers/fetchAlbumMetadata");
const isId = require("../helpers/isId");

router.get(
	"/albums/:id/editorialNotes",
	param("id").notEmpty().withMessage("Album ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}
		const albumDir = path.join(__dirname, "../albums", id);
		// 1 read from metadata.json to see if editorialNotes exists
		const metadataPath = path.join(albumDir, "metadata.json");
		if (!fs.existsSync(metadataPath)) {
			return res.status(404).json({
				success: false,
				error: "Metadata file not found",
			});
		}
		const metadata = JSON.parse(
			await fs.promises.readFile(metadataPath, "utf-8")
		);
		if (metadata.editorialNotes){
			return res.status(200).json({
				success: true,
				editorialNotes: metadata.editorialNotes,
			});
		}
		const editorialNotesPath = path.join(albumDir, "editorialNotes.json");
		if (!fs.existsSync(editorialNotesPath)) {
			return res.status(404).json({
				success: false,
				error: "Editorial notes file not found",
			});
		}
		const editorialNotes = JSON.parse(
			await fs.promises.readFile(editorialNotesPath, "utf-8")
		);
		return res.status(200).json({
			success: true,
			...editorialNotes,
		});
	})
);

router.get(
	"/albums/:id/metadata",
	param("id").notEmpty().withMessage("Album ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		try {
			const albumDir = path.join(__dirname, "../albums", id);
			// if it exists, read the metadata.json file
			if (fs.existsSync(path.join(albumDir, "metadata.json"))) {
				const metadataPath = path.join(albumDir, "metadata.json");
				const metadataRaw = await fs.promises.readFile(
					metadataPath,
					"utf-8"
				);
				const metadata = JSON.parse(metadataRaw);
				console.log(metadata);
				return res.status(200).json(metadata);
			} else {
				// fetch it
				const metadata = await fetchAlbumMetadata(
					id,
					req.headers["user-agent"]
				);
				// save it to metadata.json
				await fs.promises.mkdir(albumDir, { recursive: true });
				await fs.promises.writeFile(
					path.join(albumDir, "metadata.json"),
					JSON.stringify(metadata.albumData, null, 4)
				);
				console.log(metadata);
				return res.status(200).json(metadata.albumData);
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
	"/albums/:id/artwork/:size",
	param("id").notEmpty().withMessage("Album ID is required"),
	param("size").notEmpty().withMessage("Artwork size is required"),
	asyncHandler(async (req, res) => {
		const start = Date.now();
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const size = req.params.size;
		if (!["full", "small"].includes(size)) {
			return res.status(400).json({
				success: false,
				error: "Invalid artwork size. Valid sizes are: full, small",
			});
		}
		const albumDir = path.join(__dirname, "../albums", id);
		const artworkPath = path.join(albumDir, `artwork_${size}.png`);
		if (!fs.existsSync(artworkPath)) {
			const fetchUrl = `https://music.apple.com/us/album/${id}`;
			console.debug(`Fetching artwork from ${fetchUrl} for album ${id}`);
			let response;
			try {
				response = await axios.get(fetchUrl, {
					headers: {
						"User-Agent": req.headers["user-agent"],
					},
				});
			} catch (err) {
				console.dir(err, { depth: null });

				if (err.cause) {
					console.dir(err.cause, { depth: null });
				}

				if (err.errors) {
					console.dir(err.errors, { depth: null });
				}

				fs.writeFileSync(
					"debug/fetchAlbumMetadataError.json",
					JSON.stringify(err, null, 4)
				);

				throw err;
			}
			const $ = cheerio.load(response.data);
			const serverData = JSON.parse(
				$("script#serialized-server-data").html()
			);
			const artwork =
				serverData.data[0].data.sections[0].items[0].artwork
					?.dictionary;
			if (artwork) {
				const artworkUrl = artwork.url;
				const height = size === "full" ? artwork.height : 200;
				const width = size === "full" ? artwork.width : 200;
				const finalArtworkUrl = getFullArt(artworkUrl, height, width);
				const artworkResponse = await axios.get(finalArtworkUrl, {
					responseType: "arraybuffer",
				});
				await fs.promises.mkdir(albumDir, { recursive: true });
				await fs.promises.writeFile(artworkPath, artworkResponse.data);
				res.sendFile(artworkPath);
				console.log(
					`[${Date.now() - start}ms] Fetched and served artwork for album ${id}, size ${size}`
				);
				return;
			}
		} else {
			res.sendFile(artworkPath);
			console.log(
				`[${Date.now() - start}ms] Served cached artwork for album ${id}, size ${size}`
			);
			return;
		}
	})
);

router.get(
	"/albums/:id/motion-art/:type",
	param("id").notEmpty().withMessage("Album ID is required"),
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
		const motionArtPath = path.join(
			__dirname,
			"../",
			"albums",
			id,
			`artwork_motion_${type}.mp4`
		);
		if (fs.existsSync(motionArtPath)) {
			console.log(`Serving cached motion art from ${motionArtPath}`);
			return res.sendFile(motionArtPath);
		} else {
			// fetch it
			console.log(`Fetching motion art for album ${id} of type ${type}`);
			let resp = await getEditorialArt(id, req.headers["user-agent"]);
			console.log("Editorial art response:", resp);
			if (resp.motionArtworkAvailable) {
				console.log(
					`Motion art available for album ${id}, type ${type}`
				);
				const url = await getUrlFromM3U8(
					resp.resources.motionArtwork[type]
				);
				console.log(`Fetched motion art URL: ${url}`);
				const response = await axios.get(url, {
					responseType: "arraybuffer",
				});
				await fs.promises.mkdir(path.join(__dirname, "../albums", id), {
					recursive: true,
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
	"/albums/:id/editorial-art",
	param("id").notEmpty().withMessage("Album ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const { resources, ...rest } = await getEditorialArt(
			id,
			req.headers["user-agent"]
		);
		return res.status(200).json({
			success: true,
			...resources.editorialArtwork,
		});
	})
);

router.get(
	"/albums/:id/editorial-art/:type",
	param("id").notEmpty().withMessage("Album ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const type = req.params.type || "square"; // default to square if not provided
		if (
			![
				"staticDetailSquare",
				"staticDetailTall",
				"superHeroTall",
				"storeFlowcase",
				"subscriptionHero",
			].includes(type)
		) {
			return res.status(400).json({
				success: false,
				error: "Invalid editorial art type",
			});
		}
		// check if the file exists
		const editorialArtPath = path.join(
			__dirname,
			"../",
			"albums",
			id,
			`artwork_editorial_${type}.png`
		);
		if (fs.existsSync(editorialArtPath)) {
			console.log(
				`Serving cached editorial art from ${editorialArtPath}`
			);
			return res.sendFile(editorialArtPath);
		}
		const { resources, ...rest } = await getEditorialArt(
			id,
			req.headers["user-agent"]
		);
		let url = resources.editorialArtwork[type];
		if (!url) {
			return res.status(404).json({
				success: false,
				error: "Editorial art not found for the specified type",
			});
		}
		await axios
			.get(url, { responseType: "arraybuffer" })
			.then((response) => {
				const editorialArtPath = path.join(
					__dirname,
					"../",
					"albums",
					id,
					`artwork_editorial_${type}.png`
				);
				fs.writeFileSync(editorialArtPath, response.data);
				return res.sendFile(editorialArtPath);
			});
	})
);

router.get(
	"/albums/:id/isInLibrary",
	param("id").notEmpty().withMessage("Album ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		const albumDir = path.join(__dirname, "../albums", id);
		if (!fs.existsSync(albumDir)) {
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
	"/album/:id",
	param("id").notEmpty().withMessage("Album ID is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		const albumId = req.params.id;
		if (!isId(id)) {
			return res.status(400).json({
				success: false,
				error: "Invalid ID",
			});
		}

		let raw = req.query.raw === "true"; // Check if includeRaw query parameter is set to true
		try {
			//check if album is already under their folder /albums/${id}/metadata.json
			const albumsPath = path.join(
				__dirname,
				`../albums/${albumId}/metadata.json`
			);
			if (fs.existsSync(albumsPath) && !raw) {
				const cachedalbums = JSON.parse(
					fs.readFileSync(albumsPath, "utf-8")
				);
				let cachedTime = new Date(cachedalbums.cachedAt);
				let now = new Date();
				let daysSinceCached =
					(now - cachedTime) / (1000 * 60 * 60 * 24);
				if (daysSinceCached < 7) {
					// If cached within the last 7 days
					console.log(
						"Returning cached album metadata for id:",
						albumId
					);
					return res.json({
						cached: true,
						success: true,
						metadata: cachedalbums,
					});
				}
			}
			// else fetch their metadata

			const albumMetadata = await fetchAlbumMetadata(
				albumId,
				req.headers["user-agent"]
			);
			res.json({
				cached: false,
				success: true,
				metadata: albumMetadata,
			});

			// remove raw data before saving to album-metadata.json
			delete albumMetadata.raw;

			fs.writeFileSync(
				path.join(__dirname, "../debug/albumMetadata.json"),
				JSON.stringify(albumMetadata, null, 4)
			);

			const albumsDir = path.join(__dirname, `../albums/${albumId}`);
			if (!fs.existsSync(albumsDir)) {
				fs.mkdirSync(albumsDir, { recursive: true });
			}
			fs.writeFileSync(
				path.join(albumsDir, "metadata.json"),
				JSON.stringify(
					{ ...albumMetadata, cachedAt: new Date().toISOString() },
					null,
					4
				)
			);
		} catch (error) {
			console.error("Error in /albumMetadata:", error);
			res.status(500).json({
				success: false,
				error: "Internal Server Error",
			});
		}
	})
);

module.exports = router;
