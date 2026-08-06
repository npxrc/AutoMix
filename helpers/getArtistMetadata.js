require("dotenv").config();
const axios = require("axios");
const cheerio = require("cheerio");
const getUrlFromM3U8 = require("./getUrlFromM3U8");
const { appleClient, appleApiClient } = require("./httpClient");
const getProtectedUrl = require("./getProtectedUrl");
const { getSmallArt, getFullArt } = require("./getArtSize");
const fs = require("fs");
const path = require("path");
function processScrapeData(response) {
	const $ = cheerio.load(response.data);
	const serverData = JSON.parse($("script#serialized-server-data").html());
	if (!serverData) {
		console.error("No server data found for artist:", artistId);
		return null;
	}
	fs.writeFileSync(
		path.join(__dirname, "../debug/artistScrapeRaw.json"),
		JSON.stringify(serverData, null, 4)
	);
	const discography = {
		essentials: null,
		latestRelease: null,
		topSongs: [],
		albums: [],
		singles: [],
		appearsOn: [],
		similarArtists: [],
		concerts: [],
	};
	const sections = serverData.data[0].data.sections;
	const essentialsSection = sections.find(
		(section) =>
			section.header?.item?.titleLink?.title == "Essential Albums"
	);
	const latestReleaseSection = sections.find(
		(section) => section.pinnedLeadingItem?.item?.title == "Latest Release"
	);
	const topSongsSection = sections.find(
		(section) => section.header?.item?.titleLink?.title == "Top Songs"
	);
	const albumsSection = sections.find(
		(section) => section.header?.item?.titleLink?.title == "Albums"
	);
	const singlesSection = sections.find(
		(section) => section.header?.item?.titleLink?.title == "Singles & EPs"
	);
	const appearsOnSection = sections.find(
		(section) => section.header?.item?.titleLink?.title == "Appears On"
	);
	const similarArtistsSection = sections.find(
		(section) => section.header?.item?.titleLink?.title == "Similar Artists"
	);
	const concertsSection = sections.find(
		(section) =>
			section.header?.item?.titleLink?.title == "All Upcoming Concerts"
	);

	console.debug("Discography sections found for artist.", {
		latestReleaseSection: !!latestReleaseSection,
		topSongsSection: !!topSongsSection,
		albumsSection: !!albumsSection,
		singlesSection: !!singlesSection,
		appearsOnSection: !!appearsOnSection,
		similarArtistsSection: !!similarArtistsSection,
		concertsSection: !!concertsSection,
	});
	console.debug("Processing discography sections for artist");
	console.debug("Processing essentials section for artist");
	if (essentialsSection) {
		try {
			discography.essentials = essentialsSection.items.map((item) => {
				return {
					id: item.contentDescriptor.identifiers.storeAdamID,
					name: item.titleLinks[0].title,
					type: item.contentDescriptor.kind,
					details: item.subtitleLinks[0].title,
					fullArt: getFullArt(
						item.artwork.dictionary.url,
						item.artwork.dictionary.height,
						item.artwork.dictionary.width
					),
					smallArt: getSmallArt(item.artwork.dictionary.url, 200),
					url: item.contentDescriptor.url,
					contentRating: item.showExplicitContentBadge
						? "explicit"
						: null,
					year: item.subtitleLinks[0].title,
					trackCount: item.trackCount,
				};
			});
		} catch (error) {
			console.error("Error processing essentials section:", error);
		}
	}
	console.debug("Processing latest release section for artist");
	if (latestReleaseSection) {
		try {
			let latestReleaseItem = latestReleaseSection.pinnedLeadingItem;
			let fullArt = getFullArt(
				latestReleaseItem.item.artwork.dictionary.url,
				latestReleaseItem.item.artwork.dictionary.height,
				latestReleaseItem.item.artwork.dictionary.width
			);
			let smallArt = getSmallArt(
				latestReleaseItem.item.artwork.dictionary.url,
				latestReleaseItem.item.artwork.dictionary.height,
				latestReleaseItem.item.artwork.dictionary.width
			);
			discography.latestRelease = {
				id: latestReleaseItem.item.contentDescriptor.identifiers
					.storeAdamID,
				name: latestReleaseItem.title,
				type: latestReleaseItem.item.contentDescriptor.kind,
				fullArt: fullArt,
				smallArt: smallArt,
				releaseDate: latestReleaseItem.item.headline,
				url: latestReleaseItem.item.contentDescriptor.url,
				contentRating: latestReleaseItem.item.showExplicitContentBadge
					? "explicit"
					: null,
			};
		} catch (error) {
			console.error("Error processing latest release section:", error);
		}
	}
	console.debug("Processing top songs section for artist");
	if (topSongsSection) {
		try {
			discography.topSongs = topSongsSection.items.map((item) => {
				let fullArt = getFullArt(
					item.artwork.dictionary.url,
					item.artwork.dictionary.height,
					item.artwork.dictionary.width
				);
				let smallArt = getSmallArt(item.artwork.dictionary.url);

				return {
					id: item.contentDescriptor.identifiers.storeAdamID,
					name: item.title,
					duration: item.duration / 1000,
					type: item.contentDescriptor.kind,
					fullArt: fullArt,
					smallArt: smallArt,
					artist: item.artistName,
					url: item.contentDescriptor.url,
				};
			});
		} catch (error) {
			console.error("Error processing top songs section:", error);
		}
	}
	console.debug("Processing albums section for artist");
	if (albumsSection) {
		try {
			discography.albums = albumsSection.items.map((item) => {
				let fullArt = getFullArt(
					item.artwork.dictionary.url,
					item.artwork.dictionary.height,
					item.artwork.dictionary.width
				);
				let smallArt = getSmallArt(item.artwork.dictionary.url, 200);

				return {
					id: item.contentDescriptor.identifiers.storeAdamID,
					name: item.titleLinks[0].title,
					type: item.contentDescriptor.kind,
					fullArt: fullArt,
					smallArt: smallArt,
					artist: item.artistName,
					url: item.contentDescriptor.url,
					trackCount: item.trackCount,
					contentRating: item.showExplicitContentBadge
						? "explicit"
						: null,
					year: item.subtitleLinks[0].title,
				};
			});
		} catch (error) {
			console.error("Error processing albums section:", error);
		}
	}
	console.debug("Processing singles section for artist");
	if (singlesSection) {
		try {
			discography.singles = singlesSection.items.map((item) => {
				let fullArt = getFullArt(
					item.artwork.dictionary.url,
					item.artwork.dictionary.height,
					item.artwork.dictionary.width
				);
				let smallArt = getSmallArt(item.artwork.dictionary.url, 200);

				return {
					id: item.contentDescriptor.identifiers.storeAdamID,
					name: item.titleLinks[0].title,
					type: item.contentDescriptor.kind,
					fullArt: fullArt,
					smallArt: smallArt,
					url: item.contentDescriptor.url,
					trackCount: item.trackCount,
					contentRating: item.showExplicitContentBadge
						? "explicit"
						: null,
					year: item.subtitleLinks[0].title,
				};
			});
		} catch (error) {
			console.error("Error processing singles section:", error);
		}
	}
	console.debug("Processing appears on section for artist");
	if (appearsOnSection) {
		try {
			discography.appearsOn = appearsOnSection.items.map((item) => {
				let fullArt = getFullArt(
					item.artwork.dictionary.url,
					item.artwork.dictionary.height,
					item.artwork.dictionary.width
				);
				let smallArt = getSmallArt(item.artwork.dictionary.url, 200);

				return {
					id: item.contentDescriptor.identifiers.storeAdamID,
					name: item.titleLinks[0].title,
					type: item.contentDescriptor.kind,
					fullArt: fullArt,
					smallArt: smallArt,
					url: item.contentDescriptor.url,
					trackCount: item.trackCount,
					contentRating: item.showExplicitContentBadge
						? "explicit"
						: null,
					ogArtist: item.subtitleLinks[0].title,
				};
			});
		} catch (error) {
			console.error("Error processing appears on section:", error);
		}
	}
	console.debug("Processing similar artists section for artist");
	if (similarArtistsSection) {
		try {
			discography.similarArtists = similarArtistsSection.items.map(
				(item) => {
					let fullArt = getFullArt(
						item.artwork.dictionary.url,
						item.artwork.dictionary.height,
						item.artwork.dictionary.width
					);
					let smallArt = getSmallArt(item.artwork.dictionary.url);

					return {
						id: item.contentDescriptor.identifiers.storeAdamID,
						name: item.title,
						type: item.contentDescriptor.kind,
						fullArt: fullArt,
						smallArt: smallArt,
						url: item.contentDescriptor.url,
					};
				}
			);
		} catch (error) {
			console.error("Error processing similar artists section:", error);
		}
	}
	console.debug("Processing concerts section for artist");
	if (concertsSection) {
		try {
			discography.concerts = concertsSection.items.map((item) => {
				return {
					id: item.contentDescriptor.identifiers.storeAdamID,
					name: item.title,
					details: item.subtitle,
					type: item.contentDescriptor.kind,
					url: item.contentDescriptor.url,
					date: item.artwork.date, // no clue why
				};
			});
		} catch (error) {
			console.error("Error processing concerts section:", error);
		}
	}

	fs.writeFileSync(
		path.join(__dirname, "../debug/artistDiscography.json"),
		JSON.stringify(discography, null, 4)
	);
	return { ...discography, raw: serverData };
}

module.exports = async function getArtistMetadata(artistId, userAgent) {
	// 1: API for artist metadata

	const apiEndpoint = `v1/catalog/us/artists/${artistId}?art%5Burl%5D=c%2Cf&extend=artistBio%2CbornOrFormed%2CeditorialArtwork%2CeditorialVideo%2CextendedAssetUrls%2Chero%2CisGroup%2Corigin%2CplainEditorialNotes%2CseoDescription%2CseoTitle&extend%5Bplaylists%5D=trackCount&format%5Bresources%5D=map&include=record-labels%2Cartists%2Cpersons%2Cbands&include%5Bconcerts%5D=venues&include%5Bmusic-videos%5D=artists&include%5Bsongs%5D=artists%2Calbums&l=en-US&limit%5Ball-upcoming-concerts%5D=8&limit%5Bartists%3Atop-songs%5D=24&meta%5Balbums%3Atracks%5D=popularity&omit%5Bresource%5D=autos&platform=web&views=all-upcoming-concerts%2Cappears-on-albums%2Ccompilation-albums%2Cfeatured-albums%2Cfeatured-on-albums%2Cfeatured-release%2Cfull-albums%2Clatest-release%2Clive-albums%2Cmore-to-hear%2Cmore-to-see%2Cmusic-videos%2Cplaylists%2Cradio-shows%2Csimilar-artists%2Csingles%2Ctop-songs`;
	console.debug("Fetching artist metadata from API:", artistId);
	const apiData = await getProtectedUrl(apiEndpoint, userAgent).then(
		async (response) => {
			console.debug("API response received for artist", artistId);
			let artist = response.data?.resources?.artists?.[artistId];
			fs.writeFileSync(
				path.join(__dirname, "../debug/artistMetadataRaw.json"),
				JSON.stringify(artist, null, 4)
			);
			if (artist) {
				let toReturn = {
					id: artist.id,
					name: artist.attributes.name,
					bio: artist.attributes.artistBio,
					cachedAt: new Date(),
					smallArt: null,
					fullArt: null,
					signature: null,
					bornOrFormed: artist.attributes.bornOrFormed
						? artist.attributes.bornOrFormed
						: null,
					editorialVideo: null,
					origin: artist.attributes.origin
						? artist.attributes.origin
						: null,
					isGroup: artist.attributes.isGroup ? true : false,

					smallArtUrl: null,
					fullArtUrl: null,
					signatureUrl: null,
				};
				if (
					artist.attributes.editorialVideo?.motionArtistWide16x9
						?.video
				) {
					console.debug("Fetching editorial video");
					toReturn.editorialVideo = await getUrlFromM3U8(
						artist.attributes.editorialVideo?.motionArtistWide16x9
							?.video,
						userAgent
					);
					console.debug("Editorial video fetched");
				}

				let smallArtUrl = getSmallArt(artist.attributes.artwork.url);
				let fullArtUrl = getFullArt(
					artist.attributes.artwork.url,
					artist.attributes.artwork.height,
					artist.attributes.artwork.width
				);
				let signatureUrl =
					artist.attributes.editorialArtwork
						.musicContentColorLogoTrimmed?.url;

				if (signatureUrl) {
					let h =
						artist.attributes.editorialArtwork
							.musicContentColorLogoTrimmed?.height;
					let w =
						artist.attributes.editorialArtwork
							.musicContentColorLogoTrimmed?.width;
					signatureUrl = getFullArt(signatureUrl, h, w);
				}

				toReturn.smallArtUrl = smallArtUrl;
				toReturn.fullArtUrl = fullArtUrl;
				toReturn.signatureUrl = signatureUrl ? signatureUrl : null;

				// cache artwork and signature images
				console.debug(
					"Caching artwork and signature images for artist",
					artistId
				);
				const cacheImage = async (url, artistId, filename) => {
					const imageResponse = await axios.get(url, {
						responseType: "arraybuffer",
					});
					if (!fs.existsSync(path.join(__dirname, "../artists"))) {
						fs.mkdirSync(path.join(__dirname, "../artists"));
					}
					if (
						!fs.existsSync(
							path.join(__dirname, "../artists", artistId)
						)
					) {
						fs.mkdirSync(
							path.join(__dirname, "../artists", artistId)
						);
					}
					fs.writeFileSync(
						path.join(__dirname, "../artists", artistId, filename),
						imageResponse.data
					);
				};
				await cacheImage(smallArtUrl, artistId, `artwork_small.png`);
				await cacheImage(fullArtUrl, artistId, `artwork_full.png`);
				if (signatureUrl) {
					await cacheImage(signatureUrl, artistId, `signature.png`);
				}
				console.debug(
					"Artwork and signature images cached for artist",
					artistId
				);

				toReturn.smallArt = `/artists/${artistId}/artwork_small.png`;
				toReturn.fullArt = `/artists/${artistId}/artwork_full.png`;
				toReturn.signature = signatureUrl
					? `/artists/${artistId}/signature.png`
					: null;

				console.debug("Api done");
				return { ...toReturn, raw: artist };
			} else {
				console.error("Artist not found:", artistId);
				return null;
			}
		}
	);

	let scrapeDone = false;
	// 2: Scrape for discography
	const artistName = apiData.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
	const scrapeUrl = `https://music.apple.com/us/artist/${artistName}/${artistId}`;
	console.debug("Scraping artist page for discography:", artistId);
	const scrapeData = await axios
		.get(scrapeUrl, {
			headers: {
				"User-Agent":
					userAgent ||
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
			},
		})
		.then((response) => {
			return processScrapeData(response);
		})
		.catch(async (error) => {
			const response = await fetchWithRetry(scrapeUrl, {
				headers: {
					"User-Agent": userAgent,
				},
			});

			const scrapeData = processScrapeData(response);
		})
		.finally(() => {
			console.debug("Scraping done for artist", artistId);
			scrapeDone = true;
		});
	while (!scrapeDone) {
		await new Promise((resolve) => setTimeout(resolve, 100));
	}

	return {
		...apiData,
		...scrapeData,
		raw: { api: apiData.raw, scrape: scrapeData?.raw },
	};
};

async function fetchWithRetry(url, options, attempts = 3) {
	let lastError;

	for (let i = 0; i < attempts; i++) {
		try {
			return await axios.get(url, options);
		} catch (err) {
			lastError = err;

			if (i < attempts - 1) {
				await new Promise((r) => setTimeout(r, 5000));
			}
		}
	}

	throw lastError;
}
