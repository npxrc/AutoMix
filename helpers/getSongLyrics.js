const axios = require('axios');
const cheerio = require('cheerio');
require('dotenv').config();
module.exports = async function getSongLyrics(id, userAgent) {
    try {
        const response = await axios.get(
            `https://amp-api.music.apple.com/v1/catalog/us/songs/${id}/syllable-lyrics?l[lyrics]=en-us&l[script]=en-Latn&extend=ttmlLocalizations`,
            {
                headers: {
                    "User-Agent": userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0',
                    "authorization": process.env.MUSIC_BEARER,
                    "media-user-token": process.env.MUSIC_USER_TOKEN,
                    "Origin": "https://music.apple.com",
                    "Referer": "https://music.apple.com/",
                    "Accept": "*/*",
                    "Accept-Language": "de-DE,en-US;q=0.9,en;q=0.8",
                    "Accept-Encoding": "gzip, deflate, br, zstd",
                    "DNT": "1",
                    "Sec-GPC": 1,
                    "Connection": "keep-alive",
                    "Sec-Fetch-Dest": "empty",
                    "Sec-Fetch-Mode": "cors",
                    "Sec-Fetch-Site": "same-site"
                }
            }
        );
        let lyrics = response.data.data[0].attributes.ttmlLocalizations;
        const $ = cheerio.load(lyrics);
        let timing = $('tt').attr('itunes:timing');
        let contributors = [];
        $('songwriters').find('songwriter').each((i, elem) => {
            contributors.push($(elem).text());
        });
        return {
            success: true,
            contributors,
            id,
            lyrics,
            timing
        };
    }
    catch (error) {
        console.error('Error in /lyrics:', error);
        if (error.status == 404) {
            return {
                success: false,
                error: "No lyrics available"
            }
        } else {
            return {
                success: false,
                error: "Internal Server Error"
            }
        }
    }
}