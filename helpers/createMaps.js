const fs = require("fs");
const fsPromises = fs.promises;
const path = require("path");
module.exports = async function createMaps() {
	// create a map of all songs, albums, and artists for easy lookup
	const songsDir = path.join(__dirname, "../songs");
	const albumsDir = path.join(__dirname, "../albums");
	const artistsDir = path.join(__dirname, "../artists");
	const songDirs = await fsPromises.readdir(songsDir);
	const albumDirs = await fsPromises.readdir(albumsDir);
	const artistDirs = await fsPromises.readdir(artistsDir);
	const songMap = {
		songs: [],
	};
	const albumMap = {
		albums: [],
	};
	const artistMap = {
		artists: [],
	};
	for (const songId of songDirs) {
		const metadataPath = path.join(
			__dirname,
			"../songs",
			songId,
			"metadata.json"
		);
		// store id, title, artistId, and albumId in the map
		if (fs.existsSync(metadataPath)) {
			const metadata = JSON.parse(
				await fsPromises.readFile(metadataPath, "utf-8")
			);
			songMap.songs.push({
				id: metadata.id,
				title: metadata.title,
				artistId: metadata.artistId,
				albumId: metadata.albumId,
			});
		}
	}
	for (const albumId of albumDirs) {
		const metadataPath = path.join(
			__dirname,
			"../albums",
			albumId,
			"metadata.json"
		);
		// store id, title, artistId in the map
		if (fs.existsSync(metadataPath)) {
			const metadata = JSON.parse(
				await fsPromises.readFile(metadataPath, "utf-8")
			);
			try {
				albumMap.albums.push({
					id: metadata.id,
					title: metadata.title,
					artistId: metadata.artist[0].id, // assuming the first artist is the main one
				});
			} catch (error) {
				console.error(`Error processing album ${albumId}:`, error);
			}
		}
	}
	for (const artistId of artistDirs) {
		const metadataPath = path.join(
			__dirname,
			"../artists",
			artistId,
			"metadata.json"
		);
		// store id and name in the map
		if (fs.existsSync(metadataPath)) {
			const metadata = JSON.parse(
				await fsPromises.readFile(metadataPath, "utf-8")
			);
			artistMap.artists.push({
				id: metadata.id,
				name: metadata.name,
			});
		}
	}
	await fsPromises.writeFile(
		path.join(__dirname, "../songMap.json"),
		JSON.stringify(songMap, null, 4)
	);
	await fsPromises.writeFile(
		path.join(__dirname, "../albumMap.json"),
		JSON.stringify(albumMap, null, 4)
	);
	await fsPromises.writeFile(
		path.join(__dirname, "../artistMap.json"),
		JSON.stringify(artistMap, null, 4)
	);

	return {
		success: true,
		songMap,
		albumMap,
		artistMap,
	};
};
