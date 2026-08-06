module.exports = function suggestFileName(song, artist, replacement = "-") {
    if (typeof song !== "string" || typeof artist !== "string")
        return "";

    return `${song}-${artist}`
        // Convert é → e, ü → u, etc.
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")

        // Lowercase for consistency
        .toLowerCase()

        // Replace anything that isn't a-z or 0-9 with the replacement
        .replace(/[^a-z0-9]+/g, replacement)

        // Collapse multiple replacements into one
        .replace(new RegExp(`${replacement}+`, "g"), replacement)

        // Trim replacement from beginning/end
        .replace(
            new RegExp(`^${replacement}+|${replacement}+$`, "g"),
            ""
        )

        // Prevent absurdly long filenames
        .slice(0, 250);
};