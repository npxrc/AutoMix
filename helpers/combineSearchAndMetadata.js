//primarily to combine search and other possible options
module.exports = function combineSearchAndMetadata(searchResults, metadata) {
    return {
        topHit: metadata,
        otherResults: searchResults.filter(result => result.id !== metadata.id)
    }
}