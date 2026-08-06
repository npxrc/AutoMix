function getFullArt(artUrl, height = 1000, width = 1000) {
	let fullArtUrl = artUrl;
	if (height && width) {
		if (height > 2000 || width > 2000) {
			//determine a new height and width that is less than 2000 while maintaining the aspect ratio
			let aspectRatio = width / height;
			if (width > height) {
				width = 2000;
				height = Math.round(width / aspectRatio);
			} else if (height > width) {
				height = 2000;
				width = Math.round(height * aspectRatio);
			} else {
				height = 2000;
				width = 2000;
			}
		}
	} else {
		height = 1000;
		width = 1000;
	}
	fullArtUrl = fullArtUrl.split("/");
	fullArtUrl.pop();
	fullArtUrl.push(`${width}x${height}.png`);
	fullArtUrl = fullArtUrl.join("/");
	return fullArtUrl;
}
function getSmallArt(artUrl, size = 100) {
	let smallArtUrl = artUrl;
	smallArtUrl = smallArtUrl.split("/");
	smallArtUrl.pop();
	smallArtUrl.push(`${size}x${size}.png`);
	smallArtUrl = smallArtUrl.join("/");
	return smallArtUrl;
}

module.exports = { getFullArt, getSmallArt };
