const fs = require("fs");
require("dotenv").config();

const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY || "KEY_NOT_SET";
const axios = require("axios");

module.exports = async function searchYT(query) {
	if (!YOUTUBE_API_KEY || YOUTUBE_API_KEY === "KEY_NOT_SET") {
		throw new Error(
			"YouTube API key is not set. Please set the YOUTUBE_API_KEY environment variable."
		);
	}
	return axios
		.get(
			`https://www.googleapis.com/youtube/v3/search?part=snippet&q=${query}&key=${YOUTUBE_API_KEY}&maxResults=10`
		)
		.then(function (response) {
			console.log(response.data);
			fs.writeFileSync(
				"debug/searchYTResultsRaw.json",
				JSON.stringify(response.data, null, 2)
			);
			return response.data.items.map((item) => ({
				id: item.id.videoId,
				title: item.snippet.title,
				thumbnail: item.snippet.thumbnails.default.url,
				channelTitle: item.snippet.channelTitle,
				publishedAt: item.snippet.publishedAt,
			}));
		});
};
