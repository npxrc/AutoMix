const fs = require("fs");
const path = require("path");
const express = require("express");
const router = express.Router();
const { body, validationResult, param } = require("express-validator");
const asyncHandler = require("../middleware/asyncHandler");

let activeArtist = { id: null }; // Initialize activeArtist variable

router.post(
	"/playing/:id",
	param("id").notEmpty().withMessage("Song ID is required"),
	asyncHandler(async (req, res) => {
		const errors = validationResult(req);
		if (!errors.isEmpty()) {
			return res
				.status(400)
				.json({ success: false, errors: errors.array() });
		}
		let activeSong = req.params.id;
		let songLibrary = JSON.parse(
			fs.readFileSync(path.join(__dirname, "../songMap.json"), "utf-8")
		);
		const song = songLibrary.songs.find((s) => s.id === activeSong);
		let artistId = song ? song.artistId : null;
		activeArtist = { id: artistId }; // Update activeArtist variable
		res.json({ success: true, activeArtist });
	})
);
router.get(
	"/activeArtist",
	asyncHandler(async (req, res) => {
		res.json({ success: true, activeArtist });
	})
);

module.exports = router;
