const path = require("path");
const fs = require("fs");
const axios = require("axios");
const cheerio = require("cheerio");

/**
 * Download a song from yt-api.org using HTTP requests only.
 * @param {string} songId      - YouTube video ID (e.g. 'TxUdlC0057s')
 * @param {string} fileName    - Desired filename (without extension)
 * @param {string} [userAgent] - Optional custom User‑Agent string
 * @returns {Promise<{success: boolean, filePath?: string}>}
 */
module.exports = async function downloadSong(songId, fileName, userAgent) {
	const musicDir = path.join(__dirname, "../", "songs");
	if (!fs.existsSync(musicDir)) fs.mkdirSync(musicDir, { recursive: true });

	const ua =
		userAgent ||
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

	const BASE = "https://yt-api.org";
	const headers = (extra = {}) => ({
		Host: "yt-api.org",
		"User-Agent": ua,
		Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
		"Accept-Language": "de-DE,en-US;q=0.9,en;q=0.8",
		"Accept-Encoding": "gzip, deflate, br, zstd",
		DNT: "1",
		"Sec-GPC": "1",
		Connection: "keep-alive",
		...extra,
	});

	console.log(
		"Starting download for songId:",
		songId,
		"with fileName:",
		fileName
	);

	try {
		// 1. GET the main page to extract CSS & JS links
		const pageUrl = `${BASE}/button/mp3/${songId}`;
		const res1 = await axios.get(pageUrl, { headers: headers() });
		const $ = cheerio.load(res1.data);

		// const cssLink = $('link[rel="stylesheet"]').attr("href");
		// const jsLink = $('script[src^="/js/app.js"]').attr("src");

		// if (cssLink) {
		// 	await axios.get(`${BASE}${cssLink}`, {
		// 		headers: headers({
		// 			Accept: "text/css,*/*;q=0.1",
		// 			Referer: pageUrl,
		// 			"Sec-Fetch-Dest": "style",
		// 		}),
		// 	});
		// }

		// if (jsLink) {
		// 	await axios.get(`${BASE}${jsLink}`, {
		// 		headers: headers({
		// 			Accept: "*/*",
		// 			Referer: pageUrl,
		// 			"Sec-Fetch-Dest": "script",
		// 		}),
		// 	});
		// }

		// 5. POST to / with Authorization = base64({"videoId":"...","format":"mp3"})
		const payload = { videoId: songId, format: "mp3" };
		const authHeader = Buffer.from(JSON.stringify(payload)).toString(
			"base64"
		);

		const post1 = await axios.post(`${BASE}/`, payload, {
			headers: headers({
				Accept: "application/json",
				"Content-Type": "application/json",
				"X-Requested-With": "XMLHttpRequest",
				Authorization: authHeader,
				Origin: BASE,
				Referer: pageUrl,
				"Sec-Fetch-Dest": "empty",
				"Sec-Fetch-Mode": "cors",
				"Sec-Fetch-Site": "same-origin",
			}),
		});

		// 6. Extract the 'authorization' header from the response
		const authToken = post1.headers["authorization"];
		if (!authToken) {
			throw new Error("Missing authorization header from first POST");
		}

		// 7. POST to /api using that token
		const post2 = await axios.post(`${BASE}/api`, payload, {
			headers: headers({
				Accept: "*/*",
				"content-type": "application/x-www-form-urlencoded", // as in original
				authorization: authToken,
				Origin: BASE,
				Referer: pageUrl,
				"Sec-Fetch-Dest": "empty",
				"Sec-Fetch-Mode": "cors",
				"Sec-Fetch-Site": "same-origin",
				"Content-Length": "0", // mimics the original request
			}),
		});

		const { downloadUrl, title, format } = post2.data;
		if (!downloadUrl) {
			throw new Error("No downloadUrl in API response");
		}

		// 8. Download the MP3 file from the returned URL
		const finalPath = path.join(musicDir, fileName, `${fileName}.mp3`);
		//hopefully should be /songs/${id}/${id}.mp3
		const writer = fs.createWriteStream(finalPath);

		const downloadResponse = await axios({
			method: "GET",
			url: downloadUrl,
			responseType: "stream",
			headers: { "User-Agent": ua },
		});

		downloadResponse.data.pipe(writer);

		await new Promise((resolve, reject) => {
			writer.on("finish", resolve);
			writer.on("error", reject);
			downloadResponse.data.on("error", reject);
		});

		console.log(`Successfully downloaded: ${fileName}.mp3`);
		return { success: true, filePath: finalPath };
	} catch (error) {
		console.error("Download failed:", error.message);
		if (error.response) {
			console.error("Status:", error.response.status);
			console.error("Data:", error.response.data);
		}
		fs.writeFileSync(
			path.join(musicDir, `${fileName}_error.log`),
			`Error downloading ${songId}:\n${error.stack}\n===============\n${error?.response?.data || "No response data"}`
		);
		throw error;
	}
};
