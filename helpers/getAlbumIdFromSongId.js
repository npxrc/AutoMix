// extract song metadata from apple music song page
const axios = require('axios');
const cheerio = require('cheerio');

/**
 * "Return album ID from song ID by fetching the Apple Music song page and extracting the metadata."
 * @param {string} id "The song ID"
 * @param {string} ua "The user agent string to use for the request. If not provided, a default user agent will be used."
 * @returns {Promise<Object>} "A promise that resolves to an object containing the song metadata, or an empty object if no metadata was found."
 */
module.exports = function getAlbumIdFromSongId(id, ua) {
    return axios
        .get(`https://music.apple.com/us/song/songName/${id}`, {
            headers: {
                'User-Agent':
                    ua ||
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0'
            }
        })
        .then(response => {
            const $ = cheerio.load(response.data);

            let metadata = $('script#serialized-server-data').html();
            metadata = JSON.parse(metadata);
            const songData = metadata?.data?.[0]?.data;
            const sections = songData?.sections ?? [];
            if (!sections) {
                console.log('No sections found in the song data.');
                return null;
            }
            const firstSection = sections[0];
            let albumId = firstSection?.items?.[0]?.albumLinks?.[0]?.segue.destination.contentDescriptor.identifiers.storeAdamID ?? null;
            return albumId;
        });
}