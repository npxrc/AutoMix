const { execFile } = require("child_process");
const { promisify } = require("util");
const fs = require("fs/promises");
const path = require("path");

const execFileAsync = promisify(execFile);

async function trimLeadingSilence(filePath) {
	const tempPath = path.join(
		path.dirname(filePath),
		`${path.parse(filePath).name}.tmp.mp3`
	);

	await execFileAsync("ffmpeg", [
		"-y",
		"-i",
		filePath,
		"-af",
		"silenceremove=start_periods=1:start_duration=0.1:start_threshold=-50dB",
		tempPath,
	]);

	await fs.rename(tempPath, filePath);
}

module.exports = trimLeadingSilence;
