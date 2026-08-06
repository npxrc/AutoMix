require("dotenv").config();
const axios = require("axios");
const fs = require("fs");
const getProtectedUrl = require("./getProtectedUrl");
const { getFullArt, getSmallArt } = require("./getArtSize");
/**
 *
 * @param {string} albumId "The album ID from the search results"
 * @param {string} userAgent "The user agent string to use for the request. If not provided, a default user agent will be used."
 * @returns {
 *  success: boolean,
 *  motionArtworkAvailable: boolean,
 *  editorialArtworkAvailable: boolean,
 *  resources: {
 *    motionArtwork: {
 *     square: string,
 *     tall: string,
 *     square1x1: string,
 *     video3x4: string
 *   },
 *   editorialArtwork: {
 *      staticDetailSquare: string,
 *     staticDetailTall: string,
 *    subscriptionHero: string,
 *   superHeroTall: string,
 *  storeFlowcase: string
 * }
 * }
 */
module.exports = async function getEditorialArt(albumId, userAgent) {
	const url = `https://amp-api.music.apple.com/v1/catalog/us/albums/${albumId}?art%5Burl%5D=f&extend=editorialArtwork%2CeditorialVideo%2CextendedAssetUrls%2Coffers%2CseoDescription%2CseoTitle&fields%5Bartists%5D=name%2Curl&fields%5Bcurators%5D=name&fields%5Brecord-labels%5D=name%2Curl&format%5Bresources%5D=map&include=record-labels%2Cartists&include%5Bmusic-videos%5D=artists&include%5Bplaylists%5D=curator&include%5Bsongs%5D=artists%2Ccomposers%2Calbums&l=en-US&meta%5Balbums%3Atracks%5D=popularity&platform=web&views=appears-on%2Caudio-extras%2Cmore-by-artist%2Cother-versions%2Crelated-videos%2Cvideo-extras%2Cyou-might-also-like`;
	return getProtectedUrl(url, userAgent)
		.then((response) => {
			const allAlbums = response.data?.resources?.albums;
			if (!allAlbums) {
				console.error("No albums found in the response.");
				return {};
			}
			const currentAlbum = allAlbums[albumId];
			if (!currentAlbum) {
				console.error(`No album found for ID: ${albumId}`);
				return {};
			}

			fs.writeFileSync(
				"./debug/getMotionM3U8.json",
				JSON.stringify(currentAlbum, null, 2)
			);

			const motionArtwork = currentAlbum?.attributes?.editorialVideo;
			const editorialArtwork = currentAlbum?.attributes?.editorialArtwork;

			let toReturn = {
				motionArtworkAvailable: false,
				editorialArtworkAvailable: false,
				resources: {
					motionArtwork: {},
					editorialArtwork: {},
				},
			};
			if (motionArtwork) {
				toReturn.motionArtworkAvailable = true;
				toReturn.resources.motionArtwork = {
					square: motionArtwork.motionDetailSquare.video,
					tall: motionArtwork.motionDetailTall.video,
					square1x1: motionArtwork.motionSquareVideo1x1.video,
					video3x4: motionArtwork.motionTallVideo3x4.video,
				};
			}
			if (editorialArtwork) {
				toReturn.editorialArtworkAvailable = true;
				let staticDetailSquare = editorialArtwork.staticDetailSquare;
				if (staticDetailSquare) {
					staticDetailSquare = getFullArt(
						staticDetailSquare.url,
						staticDetailSquare.height,
						staticDetailSquare.width
					);
				}

				let staticDetailTall = editorialArtwork.staticDetailTall;
				if (staticDetailTall) {
					staticDetailTall = getFullArt(
						staticDetailTall.url,
						staticDetailTall.height,
						staticDetailTall.width
					);
				}

				let subscriptionHero = editorialArtwork.subscriptionHero;
				if (subscriptionHero) {
					subscriptionHero = getFullArt(
						subscriptionHero.url,
						subscriptionHero.height,
						subscriptionHero.width
					);
				}

				let superHeroTall = editorialArtwork.superHeroTall;
				if (superHeroTall) {
					superHeroTall = getFullArt(
						superHeroTall.url,
						superHeroTall.height,
						superHeroTall.width
					);
				}

				let storeFlowcase = editorialArtwork.storeFlowcase;
				if (storeFlowcase) {
					storeFlowcase = getFullArt(
						storeFlowcase.url,
						storeFlowcase.height,
						storeFlowcase.width
					);
				}

				toReturn.resources.editorialArtwork = {
					staticDetailSquare: staticDetailSquare,
					staticDetailTall: staticDetailTall,
					subscriptionHero: subscriptionHero,
					superHeroTall: superHeroTall,
					storeFlowcase: storeFlowcase,
				};
			}
			return toReturn;
		})
		.catch((error) => {
			console.error("Error fetching editorial art");
			fs.writeFileSync(
				"./debug/getMotionM3U8_error.json",
				JSON.stringify(error, null, 4)
			);
			return {};
		});
};
