const cheerio = require('cheerio');
module.exports = function getSectionsFromLyrics(lyrics) {
    //load the ttml into cheerio
    const $ = cheerio.load(lyrics, { xmlMode: true });
    let sections = [];
    //now find the itunes:songPart attribute of the body > divs
    $('body > div').each((i, el) => {
        const section = $(el).attr('itunes:songPart');
        const begin = $(el).attr('begin');
        const end = $(el).attr('end');
        sections.push({
            section,
            begin,
            end
        });
    });
    return sections;
}