// extract song metadata from apple music song page
const axios = require("axios");
const cheerio = require("cheerio");
const suggestFileName = require("./suggestFileName");
const { getSmallArt, getFullArt } = require("./getArtSize");

/**
 * "Fetches and extracts song metadata from Apple Music using the provided song ID."
 * @param {string} id "The song ID from the search results"
 * @param {string} ua "The user agent string to use for the request. If not provided, a default user agent will be used."
 * @returns {Promise<Object>} "A promise that resolves to an object containing the song metadata, or an empty object if no metadata was found."
 */
module.exports = function fetchSongMetadata(id, ua) {
	return axios
		.get(`https://music.apple.com/us/song/songName/${id}`, {
			headers: {
				"User-Agent":
					ua ||
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
			},
		})
		.then(async (response) => {
			const $ = cheerio.load(response.data);

			let metadata = $("script#serialized-server-data").html();

			if (!metadata) {
				console.log("No metadata found for this song.");
				return {};
			}

			metadata = JSON.parse(metadata);

			const songData = metadata?.data?.[0]?.data;
			const sections = songData?.sections ?? [];
			const basicData = sections[0];

			let artUrl =
				basicData?.items?.[0]?.artwork?.dictionary?.url ?? null;
			if (artUrl) {
				artUrl = getFullArt(artUrl, 500, 500);
			}

			//now save artwork to /songs/${id}/artwork.png
			const fs = require("fs");
			const path = require("path");
			const dir = path.join(__dirname, "../songs", id);
			await fs.promises.mkdir(dir, { recursive: true });
			const artPath = path.join(dir, "artwork.png");
			if (artUrl) {
				const artResponse = await axios.get(artUrl, {
					responseType: "arraybuffer",
				});
				await fs.promises.writeFile(artPath, artResponse.data);
			}

			let relativeArtPath = "/songs/" + id + "/artwork.png";

			const toReturn = {
				title: basicData?.items?.[0]?.title ?? null,
				album: basicData?.items?.[0]?.album ?? null,
				releaseDate: basicData?.items?.[0]?.releaseDate ?? null,
				artist: basicData?.items?.[0]?.artists ?? null,
				urlFriendlyName: suggestFileName(
					basicData?.items?.[0]?.title ?? "",
					basicData?.items?.[0]?.artists ?? "",
					"-"
				),
				artworkPath: relativeArtPath,
				artworkUrl: artUrl,
				credits: [],
				id: id,
				artistId:
					basicData?.items?.[0]?.artistLinks?.[0]?.segue.destination
						.contentDescriptor.identifiers.storeAdamID ?? null,
				albumId:
					basicData?.items?.[0]?.albumLinks?.[0]?.segue.destination
						.contentDescriptor.identifiers.storeAdamID ?? null,
			};

			const importantSections = [
				"Performing Artists",
				"Composition & Lyrics",
				"Production & Engineering",
			];

			for (const section of sections) {
				if (!importantSections.includes(section?.title)) {
					continue;
				}

				let sectionToPush = {
					section: section.title,
					people: [],
				};

				for (const item of section.items ?? []) {
					let imageUrl = item?.artwork?.dictionary?.url ?? null;
					if (imageUrl) {
						if (
							!imageUrl.startsWith(
								"https://is1-ssl.mzstatic.com/image/thumb/gen/"
							)
						) {
							imageUrl = imageUrl.split("/");
							imageUrl.pop();
							imageUrl.push(
								`${item?.artwork?.dictionary?.width ?? 500}x${item?.artwork?.dictionary?.height ?? 500}cc.jpg`
							);
							imageUrl = imageUrl.join("/");
						} else {
							imageUrl = getFullArt(imageUrl, 500, 500);
						}
					}

					let smallArt = item?.artwork?.dictionary?.url ?? null;
					if (smallArt) {
						if (
							!smallArt.startsWith(
								"https://is1-ssl.mzstatic.com/image/thumb/gen/"
							)
						) {
							smallArt = getSmallArt(smallArt);
						} else {
							smallArt = getSmallArt(smallArt);
						}
					}
					sectionToPush.people.push({
						name: item?.name ?? null,
						roles: item?.roleNames ?? [],
						image:
							imageUrl ?? item?.artwork?.dictionary?.url ?? null,
						smallImage: smallArt ?? null,
						height: item?.artwork?.dictionary?.height ?? null,
						width: item?.artwork?.dictionary?.width ?? null,
					});
				}

				toReturn.credits.push(sectionToPush);
			}

			if (toReturn.credits.length === 0) {
				console.log("No additional metadata found for this song.");
			}

			return { ...toReturn, raw: metadata };
		})
		.catch((err) => {
			console.error(
				`Failed to fetch metadata for song ${id}:`,
				err.message
			);
			return {
				error: `Failed to fetch metadata for song ${id}: ${err.message}`,
			};
		});
};
