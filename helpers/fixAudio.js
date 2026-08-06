const fs = require("fs").promises;
const path = require("path");
const { exec } = require("child_process");
const util = require("util");
const execPromise = util.promisify(exec);

/**
 * Converts an MP3 file to Constant Bitrate (CBR) and fixes seek tables.
 * @param {string} filePath - Absolute path to the .mp3 file
 */
async function fixAudio(filePath) {
	const dir = path.dirname(filePath);
	const ext = path.extname(filePath);
	const baseName = path.basename(filePath, ext);
	const tempPath = path.join(dir, `temp_${baseName}${ext}`);

	try {
		// -y: overwrite output if temp file exists
		// -vn: strip video/embedded images that break HTML5 <audio> seeking
		// -ar 44100: standardize sample rate
		// -b:a 192k: lock to Constant Bitrate
		await execPromise(
			`ffmpeg -y -i "${filePath}" -map_metadata -1 -map_chapters -1 -af "silenceremove=start_periods=1:start_duration=0.1:start_threshold=-50dB" -codec:a libmp3lame -b:a 192k -vn -ar 44100 "${tempPath}"`
		);

		// Replace the original corrupted/VBR file with the clean CBR file
		await fs.rename(tempPath, filePath);
		return filePath;
	} catch (error) {
		// Clean up temp file if command failed
		try {
			await fs.unlink(tempPath);
		} catch (e) {}
		throw new Error(`FFmpeg fixAudio failed: ${error.message}`);
	}
}

module.exports = fixAudio;
