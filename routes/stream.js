const fs = require("fs");
const path = require("path");
const express = require("express");
const router = express.Router();
const { body, validationResult, param } = require("express-validator");
const asyncHandler = require("../middleware/asyncHandler");

const axios = require("axios");
require("dotenv").config();

router.get(
	"/songs/:id/audio",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const id = req.params.id;
		const songDir = path.join(__dirname, "../songs", id);
		const audioPath = path.join(songDir, `${id}.mp3`);

		if (!fs.existsSync(audioPath)) {
			return res.status(404).json({
				success: false,
				error: "Audio file not found",
			});
		}

		// stream it
		res.setHeader("Content-Type", "audio/mpeg");
		res.setHeader("Content-Disposition", `inline; filename="${id}.mp3"`);
		const readStream = fs.createReadStream(audioPath);
		readStream.pipe(res);
	})
);

router.post("/getProtectedUrl", async (req, res) => {
	try {
		const { url, method, body, headers: userHeaders } = req.body;

		if (!url) {
			return res.status(400).json({
				error: "Missing required field: url",
			});
		}

		if (!method) {
			return res.status(400).json({
				error: "Missing required field: method",
			});
		}

		const axiosMethod = method.toLowerCase();

		if (!axios[axiosMethod]) {
			return res.status(400).json({
				error: `Unsupported HTTP method: ${method}`,
			});
		}

		const headers = userHeaders || {
			Accept: "*/*",
			"Accept-Encoding": "gzip, deflate, br, zstd",
			"Accept-Language": "de-DE,en-US;q=0.9,en;q=0.8",
			"Alt-Used": "amp-api.music.apple.com",
			authorization: process.env.MUSIC_BEARER,
			"Cache-Control": "no-cache",
			Connection: "keep-alive",
			DNT: "1",
			"media-user-token": process.env.MUSIC_USER_TOKEN,
			Origin: "https://music.apple.com",
			Pragma: "no-cache",
			Priority: "u=4",
			Referer: "https://music.apple.com/",
			"Sec-Fetch-Dest": "empty",
			"Sec-Fetch-Mode": "cors",
			"Sec-Fetch-Site": "same-site",
			"Sec-GPC": "1",
			TE: "trailers",
			"User-Agent":
				"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
			"x-apple-client-version": "2628.7.0-external",
		};

		const config = {
			headers,
			validateStatus: () => true, // Forward non-2xx responses instead of throwing
		};

		// Methods that send a request body
		if (["post", "put", "patch", "delete"].includes(axiosMethod)) {
			config.data = body;
		}

		const response = await axios({
			method: axiosMethod,
			url,
			...config,
		});

		res.status(response.status).json({
			status: response.status,
			headers: response.headers,
			data: response.data,
		});
	} catch (err) {
		console.error(err);

		res.status(500).json({
			error: err.message,
		});
	}
});

router.get(
	"/teststream",
	asyncHandler(async (req, res) => {
		const songId = "1364709436";
		const p1headers = {
			Host: "play.music.apple.com",
			"User-Agent": req.headers["user-agent"],
			Accept: "application/json",
			"Accept-Language": "de-DE,en-US;q=0.9,en;q=0.8",
			"Accept-Encoding": "gzip, deflate, br, zstd",
			Referer: "https://music.apple.com/",
			authorization: process.env.MUSIC_BEARER,
			"content-type": "application/json",
			"x-apple-music-user-token": process.env.MUSIC_USER_TOKEN,
			Origin: "https://music.apple.com",
			DNT: "1",
			Connection: "keep-alive",
			"Sec-Fetch-Dest": "empty",
			"Sec-Fetch-Mode": "cors",
			"Sec-Fetch-Site": "same-site",
			"Sec-GPC": "1",
			Priority: "u=4",
			Pragma: "no-cache",
			"Cache-Control": "no-cache",
			TE: "trailers",
		};

		const body = {
			salableAdamId: songId,
		};

		const p1response = await axios.post(
			"https://play.music.apple.com/WebObjects/MZPlay.woa/wa/webPlayback",
			body,
			{ headers: p1headers }
		);

		fs.writeFileSync(
			path.join(__dirname, "../debug/teststream-P1.json"),
			JSON.stringify(p1response.data, null, 4)
		);

		const songsFromP1 = p1response.data.songList[0].assets;
		fs.writeFileSync(
			path.join(__dirname, "../debug/teststream-songsFromP1.json"),
			JSON.stringify(songsFromP1, null, 4)
		);
		const songAsset = songsFromP1.find(
			(asset) => asset.metadata.itemId === songId
		);

		fs.writeFileSync(
			path.join(__dirname, "../debug/teststream-songAsset.json"),
			JSON.stringify(songAsset, null, 4)
		);
		const m3u8Url = songAsset.URL;
		const baseUrl = m3u8Url.substring(0, m3u8Url.lastIndexOf("/"));

		const p2headers = {
			Host: "aod-ssl.itunes.apple.com",
			"User-Agent": req.headers["user-agent"],
			Accept: "*/*",
			"Accept-Language": "de-DE,en-US;q=0.9,en;q=0.8",
			"Accept-Encoding": "gzip, deflate, br, zstd",
			Referer: "https://music.apple.com/",
			Origin: "https://music.apple.com",
			DNT: "1",
			Connection: "keep-alive",
			"Sec-Fetch-Dest": "empty",
			"Sec-Fetch-Mode": "cors",
			"Sec-Fetch-Site": "same-site",
			"Sec-GPC": "1",
			Priority: "u=4",
			Pragma: "no-cache",
			"Cache-Control": "no-cache",
		};
		const m3u8Response = await axios.get(m3u8Url, { headers: p2headers });
		fs.writeFileSync(
			path.join(__dirname, "../debug/teststream-m3u8Response.m3u8"),
			m3u8Response.data
		);
		const segments = parseM3U8(m3u8Response.data);

		// Set headers for streaming
		res.setHeader("Content-Type", "audio/mp4");
		res.setHeader(
			"Content-Disposition",
			'attachment; filename="audio.mp4"'
		);

		try {
			for (const segment of segments) {
				console.log(
					`Streaming segment: ${segment.file}, range: ${segment.byterange.offset}-${segment.byterange.offset + segment.byterange.length - 1}`
				);
				const response = await axios({
					method: "get",
					url: `${baseUrl}/${path.basename(segment.file)}`,
					responseType: "stream",
					headers: {
						Host: "aod-ssl.itunes.apple.com",
						"User-Agent":
							"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
						Accept: "*/*",
						"Accept-Language": "de-DE,en-US;q=0.9,en;q=0.8",
						"Accept-Encoding": "identity",
						Referer: "https://music.apple.com/",
						range: `bytes=${segment.byterange.offset}-${segment.byterange.offset + segment.byterange.length - 1}`,
						Origin: "https://music.apple.com",
						DNT: "1",
						Connection: "keep-alive",
						"Sec-Fetch-Dest": "empty",
						"Sec-Fetch-Mode": "cors",
						"Sec-Fetch-Site": "same-site",
						"Sec-GPC": "1",
						Priority: "u=4",
						Pragma: "no-cache",
						"Cache-Control": "no-cache",
					},
				});

				// Pipe each segment directly to the response
				await new Promise((resolve, reject) => {
					response.data.pipe(res, { end: false });
					response.data.on("end", resolve);
					response.data.on("error", reject);
				});
			}

			res.end();
			console.log("Stream completed successfully");
		} catch (error) {
			console.error("Error streaming HLS:", error);
			if (!res.headersSent) {
				res.status(500).json({ error: "Failed to stream audio" });
			}
		}
	})
);

function parseM3U8(m3u8Content) {
	const lines = m3u8Content.split("\n");
	const segments = [];
	let currentSegment = null;
	let currentFile = null;

	for (const line of lines) {
		const trimmed = line.trim();

		if (trimmed.startsWith("#EXT-X-MAP:")) {
			// Parse initialization segment
			const uriMatch = trimmed.match(/URI="([^"]+)"/);
			const byterangeMatch = trimmed.match(/BYTERANGE="([^"]+)"/);
			if (uriMatch && byterangeMatch) {
				const [length, offset] = byterangeMatch[1]
					.split("@")
					.map(Number);
				segments.push({
					isInit: true,
					file: uriMatch[1],
					byterange: { length, offset },
				});
			}
		} else if (trimmed.startsWith("#EXTINF:")) {
			// Start a new segment
			const durationMatch = trimmed.match(/#EXTINF:([\d.]+)/);
			if (durationMatch) {
				currentSegment = {
					duration: parseFloat(durationMatch[1]),
					isInit: false,
				};
			}
		} else if (trimmed.startsWith("#EXT-X-BYTERANGE:")) {
			// Parse byte range
			const range = trimmed.split(":")[1].trim();
			const [length, offset] = range.split("@").map(Number);
			if (currentSegment) {
				currentSegment.byterange = { length, offset };
			}
		} else if (!trimmed.startsWith("#") && trimmed.length > 0) {
			// This is a media file reference
			currentFile = trimmed;
			if (currentSegment) {
				currentSegment.file = currentFile;
				segments.push(currentSegment);
				currentSegment = null;
			}
		}
	}

	return segments;
}

module.exports = router;
