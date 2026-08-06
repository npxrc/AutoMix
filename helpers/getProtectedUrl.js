const { appleApiClient } = require("./httpClient");

module.exports = function getProtectedUrl(url, userAgent) {
	return appleApiClient.get(url, {
		headers: userAgent
			? {
					"User-Agent": userAgent,
				}
			: undefined,
	});
};
