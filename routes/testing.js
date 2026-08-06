const express = require("express");
const fsPromises = require("fs").promises; // Use async promises for file system
const fs = require("fs");
const path = require("path");
const { getSmallArt, getFullArt } = require("../helpers/getArtSize");
const { body, validationResult, param } = require("express-validator");

const getUrlFromM3U8 = require("../helpers/getUrlFromM3U8");
const asyncHandler = require("../middleware/asyncHandler");

// Convert Node's callback-based exec into a Promise-based one

const router = express.Router();

router.get(
	"/extractHarData",
	asyncHandler(async (req, res) => {
		const harFilePath = path.join(__dirname, "debugData.har");
		const harData = await fsPromises.readFile(harFilePath, "utf-8");
		const harJson = JSON.parse(harData);
		const entries = harJson.log.entries;

		let toReturn = entries.map((entry) => {
			let cleanedHeaders = [];
			for (const header of entry.request.headers) {
				if (
					header.name.toLowerCase() !== "cookie" &&
					header.name.toLowerCase() !== "authorization" &&
					header.name.toLowerCase() !== "x-apple-music-user-token" &&
					header.name.toLowerCase() !== "music-user-token" &&
					header.name.toLowerCase() !==
						"x-apple-music-client-token" &&
					header.name.toLowerCase() !== "music-client-token"
				) {
					cleanedHeaders.push({
						name: header.name,
						value: header.value,
					});
				} else {
					cleanedHeaders.push({
						name: header.name,
						value: "<excluded for privacy>",
					});
				}
			}
			return {
				url: entry.request.url,
				method: entry.request.method,
				requestHeaders: cleanedHeaders,
				status: entry.response.status,
				contentType: entry.response.content.mimeType,
				response: entry.response.content.text
					.split("")
					.slice(0, 10000)
					.join(""),
			};
		});

		toReturn = toReturn.filter((entry) => {
			return (
				!entry.url.includes("v1/social") &&
				!entry.url.includes("v1/me") &&
				!entry.url.includes("buy.music.apple.com") &&
				!entry.url.includes("js-cdn") &&
				!entry.url.includes("xp.apple.com/config")
			);
		});

		await fsPromises.writeFile(
			path.join(__dirname, "debugDataExtracted.json"),
			JSON.stringify(toReturn, null, 4)
		);

		// create a raw urls array
		const rawUrls = toReturn.map((entry) => entry.url);
		await fsPromises.writeFile(
			path.join(__dirname, "debugDataExtractedUrls.json"),
			JSON.stringify(rawUrls, null, 4)
		);

		res.json({
			success: true,
			message: "HAR data extracted and saved to debugDataExtracted.json",
		});
	})
);

module.exports = router;
