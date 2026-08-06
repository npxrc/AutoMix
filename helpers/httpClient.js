// helpers/httpClient.js

const axios = require("axios");
const https = require("https");

const httpsAgent = new https.Agent({
	keepAlive: true,
	maxSockets: 20,
});

const commonConfig = {
	timeout: 15000,
	httpsAgent,
	headers: {
		Accept: "*/*",
		"Accept-Encoding": "gzip, deflate, br, zstd",
		"Accept-Language": "de-DE,en-US;q=0.9,en;q=0.8",
		"Cache-Control": "no-cache",
		Connection: "keep-alive",
		DNT: "1",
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
	},
};

const appleClient = axios.create(commonConfig);

const appleApiClient = axios.create({
	...commonConfig,
	baseURL: "https://amp-api.music.apple.com",
	headers: {
		...commonConfig.headers,
		authorization: process.env.MUSIC_BEARER,
		Host: "amp-api.music.apple.com",
		"Alt-Used": "amp-api.music.apple.com",
		"media-user-token": process.env.MUSIC_USER_TOKEN,
		"x-apple-client-version": "2628.7.0-external",
	},
});

module.exports = {
	appleClient,
	appleApiClient,
};
