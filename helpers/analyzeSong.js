const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs").promises;

/**
 * Analyze an audio file for BPM, key, beats, loudness, etc.
 * @param {string} filePath - Absolute or relative path to audio file
 * @returns {Promise<Object>} Analysis results
 */
module.exports = async function analyzeSong(filePath) {
	const absolutePath = path.resolve(filePath);

	try {
		await fs.access(absolutePath);
	} catch (err) {
		throw new Error(`File not found: ${absolutePath}`);
	}

	return new Promise((resolve, reject) => {
		const pythonScript = path.join(
			__dirname,
			"..",
			"analysis",
			"analyze.py"
		);
		const pythonPath = path.join(
			__dirname,
			"..",
			"analysis",
			".venv",
			"Scripts",
			"python"
		);

		console.log(`Analyzing: ${absolutePath}`);

		execFile(
			pythonPath,
			[pythonScript, absolutePath],
			{
				maxBuffer: 1024 * 1024 * 10, // 10MB buffer
			},
			async (err, stdout, stderr) => {
				// Print Python's stderr for debugging
				if (stderr) {
					console.log("Python stderr:", stderr);
				}

				if (err) {
					console.error("Python process error:", err);
					// The error might be in the JSON output, not the process itself
					// Try to parse stdout even if process exited with error
					if (stdout) {
						try {
							const result = JSON.parse(stdout);
							if (result.error) {
								reject(
									new Error(`Analysis error: ${result.error}`)
								);
							} else {
								resolve(result);
							}
							return;
						} catch (parseErr) {
							// Not valid JSON, continue with error
						}
					}
					reject(new Error(`Python error: ${stderr || err.message}`));
					return;
				}

				try {
					const result = JSON.parse(stdout);
					if (result.error) {
						reject(new Error(result.error));
						return;
					}
					// save to analysis.json in the same directory as the song
					const analysisPath = path.join(
						path.dirname(absolutePath),
						"analysis.json"
					);
					await fs.writeFile(
						analysisPath,
						JSON.stringify(result, null)
					); //keep it compact
					resolve(result);
				} catch (parseErr) {
					console.error("Failed to parse JSON. Raw stdout:", stdout);
					reject(
						new Error(
							`Failed to parse JSON. Error: ${parseErr.message}`
						)
					);
				}
			}
		);
	});
};
