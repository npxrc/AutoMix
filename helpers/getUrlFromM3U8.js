const axios = require("axios");
const { appleClient } = require("./httpClient");
module.exports = async function getUrlFromM3U8(url, userAgent) {
	return appleClient
		.get(url, {
			headers: {
				"User-Agent":
					userAgent ||
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
			},
		})
		.then((response) => {
			const m3u8Content = response.data;
			const lines = m3u8Content.split("\n");

			let largestSize = lines
				.filter((line) => line && !line.startsWith("#"))
				.at(-1);

			return appleClient
				.get(largestSize, {
					headers: {
						"User-Agent":
							userAgent ||
							"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
					},
				})
				.then((response) => {
					const largestSizeContent = response.data;
					let largestSizeLines = largestSizeContent.split("\n");
					let videoUrl = largestSizeLines
						.filter((line) => line && !line.startsWith("#"))
						.at(-1);
					let baseUrl = largestSize.substring(
						0,
						largestSize.lastIndexOf("/") + 1
					);
					let fullVideoUrl = baseUrl + videoUrl;
					console.log("Full Video URL:", fullVideoUrl);
					return fullVideoUrl;
				});
		})
		.catch((error) => {
			console.error("Error fetching motion artwork from M3U8:", error);
		});
};
