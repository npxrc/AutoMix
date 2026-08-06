const axios = require("axios");
const cheerio = require("cheerio");
const { getSmallArt, getFullArt } = require("./getArtSize");
const getUrlFromM3U8 = require("./getUrlFromM3U8");
const fs = require("fs");
const path = require("path");

/**
 * "Fetches and extracts song metadata from Apple Music using the provided song ID."
 * @param {string} id "The song ID from the search results"
 * @param {string} ua "The user agent string to use for the request. If not provided, a default user agent will be used."
 * @returns {Promise<Object>} "A promise that resolves to an object containing the song metadata, or an empty object if no metadata was found."
 */
module.exports = function fetchAlbumMetadata(id, ua) {
	return axios
		.get(`https://music.apple.com/us/album/${id}`, {
			headers: {
				"User-Agent":
					ua ||
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
			},
		})
		.then(async (response) => {
			const $ = cheerio.load(response.data);
			const scriptTag = $("script#serialized-server-data").html();
			const albumRawData = JSON.parse(scriptTag);

			fs.writeFileSync(
				path.join(__dirname, "../debug/albumRawData.json"),
				JSON.stringify(albumRawData, null, 4)
			);

			const albumData = albumRawData.data[0].data;
			const sections = albumData.sections;

			const header = sections.find(
				(section) => section.itemKind === "containerDetailHeaderLockup"
			);
			const headerItems = header.items[0];

			const tracklist = sections.find(
				(section) => section.itemKind === "trackLockup"
			);

			const otherVersions = sections.find(
				(section) =>
					section.header?.item?.titleLink?.title == "Other Versions"
			);

			const footer = sections.find(
				(section) =>
					section.itemKind === "containerDetailTracklistFooterLockup"
			);

			// Header
			let squareMotionArt = headerItems.videoArtwork;
			let tallMotionArt = headerItems.videoTallArtwork;
			let headerData = {
				title: headerItems.title,
				artist: headerItems.subtitleLinks.map((link) => {
					return {
						name: link.title,
						id: link.segue.destination.contentDescriptor.identifiers
							.storeAdamID,
					};
				}),
				smallArt: getSmallArt(headerItems.artwork.dictionary.url, 200),
				fullArt: getFullArt(
					headerItems.artwork.dictionary.url,
					headerItems.artwork.dictionary.height,
					headerItems.artwork.dictionary.width
				),
				motionArt: {
					square: headerItems.videoArtwork
						? await getUrlFromM3U8(
							headerItems.videoArtwork.dictionary
								.motionDetailSquare.video,
							ua
						)
						: null,
					tall: headerItems.videoTallArtwork
						? await getUrlFromM3U8(
							headerItems.videoTallArtwork.dictionary
								.motionDetailTall.video,
							ua
						)
						: null,
				},
				id: headerItems.contentDescriptor.identifiers.storeAdamID,
				trackCount: headerItems.trackCount,
				genre: headerItems.quaternaryTitle.split(" · ")[0],
				badges: {
					dolbyAtmos: headerItems.audioBadges.dolbyAtmos,
					dolbyAudio: headerItems.audioBadges.dolbyAudio,
					lossless: headerItems.audioBadges.lossless,
					hiResLossless: headerItems.audioBadges.hiResLossless,
					digitalMaster: headerItems.audioBadges.digitalMaster,
				},
				contentRating: headerItems.showExplicitBadge
					? "explicit"
					: null,
				editorialNotes:
					headerItems.modalPresentationDescriptor.paragraphText,
			};

			// trackList
			let trackListData = tracklist.items.map((track) => {
				return {
					title: track.title,
					artist: track.artistName
						? track.artistName
						: headerData.artist,
					smallArt: track.artwork
						? getSmallArt(track.artwork.dictionary.url, 200)
						: headerData.smallArt,
					fullArt: track.artwork
						? getFullArt(
							track.artwork.dictionary.url,
							track.artwork.dictionary.height,
							track.artwork.dictionary.width
						)
						: headerData.fullArt,
					id: track.contentDescriptor.identifiers.storeAdamID,
					trackNumber: track.trackNumber,
					duration: track.duration / 1000,
					showPopularityIndicator: track.showPopularityIndicator,
					contentRating: track.showExplicitBadge ? "explicit" : null,
				};
			});

			// Other Versions
			let otherVersionsData = null;
			if (otherVersions) {
				otherVersionsData = otherVersions.items.map((version) => {
					return {
						title: version.titleLinks[0].title,
						id: version.contentDescriptor.identifiers.storeAdamID,
						smallArt: getSmallArt(version.artwork.dictionary.url, 200),
						fullArt: getFullArt(
							version.artwork.dictionary.url,
							version.artwork.dictionary.height,
							version.artwork.dictionary.width
						),
						contentRating: version.showExplicitBadge
							? "explicit"
							: null,
						trackCount: version.trackCount,
					};
				});
			}

			// Footer
			let footerDescriptionParts =
				footer.items[0].description.split("\n");
			let footerData = {
				releaseDate: footerDescriptionParts[0],
				label: footerDescriptionParts[2],
			};

			let toReturn = {
				...headerData,
				...footerData,
				trackList: trackListData,
				otherVersions: otherVersionsData,
			};
			return { success: true, albumData: toReturn };
		})
		.catch((error) => {
			console.error("Error fetching album metadata:", error);
			return { success: false, error: error.message };
		});
};
