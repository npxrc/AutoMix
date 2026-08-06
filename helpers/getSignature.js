require("dotenv").config();
const axios = require("axios");
const getProtectedUrl = require("./getProtectedUrl");
const { getFullArt, getSmallArt } = require("./getArtSize");
module.exports = async function getSignature(artistId, userAgent) {
	const url = `https://amp-api.music.apple.com/v1/catalog/us/artists/${artistId}?art%5Burl%5D=c%2Cf&extend=artistBio%2CbornOrFormed%2CeditorialArtwork%2CeditorialVideo%2CextendedAssetUrls%2Chero%2CisGroup%2Corigin%2CplainEditorialNotes%2CseoDescription%2CseoTitle&extend%5Bplaylists%5D=trackCount&format%5Bresources%5D=map&include=record-labels%2Cartists%2Cpersons%2Cbands&include%5Bconcerts%5D=venues&include%5Bmusic-videos%5D=artists&include%5Bsongs%5D=artists%2Calbums&l=en-US&limit%5Ball-upcoming-concerts%5D=8&limit%5Bartists%3Atop-songs%5D=24&meta%5Balbums%3Atracks%5D=popularity&omit%5Bresource%5D=autos&platform=web&views=all-upcoming-concerts%2Cappears-on-albums%2Ccompilation-albums%2Cfeatured-albums%2Cfeatured-on-albums%2Cfeatured-release%2Cfull-albums%2Clatest-release%2Clive-albums%2Cmore-to-hear%2Cmore-to-see%2Cmusic-videos%2Cplaylists%2Cradio-shows%2Csimilar-artists%2Csingles%2Ctop-songs`;
	return getProtectedUrl(url, userAgent).then((response) => {
		const artist = response.data?.resources?.artists?.[artistId];
		if (artist) {
			let signature =
				artist.attributes?.editorialArtwork
					?.musicContentColorLogoTrimmed?.url;
			if (signature) {
				let height =
					artist.attributes?.editorialArtwork
						?.musicContentColorLogoTrimmed?.height;
				let width =
					artist.attributes?.editorialArtwork
						?.musicContentColorLogoTrimmed?.width;

				signature = getFullArt(signature, height, width);
				return signature;
			} else {
				console.error("Signature not found for artist:", artistId);
				return null;
			}
		}
		return null;
	});
};
