const axios = require("axios");
const fetchImageBuffer = async (imageUrl) => {
	const response = await axios.get(imageUrl, { responseType: "arraybuffer" });
	return Buffer.from(response.data, "binary");
};
const sharp = require("sharp");

// ---------- Color math helpers ----------
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const saturation = (r, g, b) => {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	return max === 0 ? 0 : (max - min) / max;
};

const toHex = (r, g, b) => {
	const clamp = (v) => Math.min(255, Math.max(0, Math.round(v * 255)));
	return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
};

// ---------- K-means (K=30) ----------
function kmeans(pixels, k, maxIter = 15) {
	const n = pixels.length / 3;
	const centroids = [];
	const assignments = new Uint16Array(n);
	const populations = new Array(k).fill(0);

	// --- K-means++ initialization ---
	// 1. Pick first centroid randomly
	let idx = Math.floor(Math.random() * n);
	centroids.push([pixels[idx * 3], pixels[idx * 3 + 1], pixels[idx * 3 + 2]]);

	// 2. Pick remaining centroids weighted by distance^2
	const distances = new Float32Array(n);
	for (let c = 1; c < k; c++) {
		let totalDist = 0;
		for (let i = 0; i < n; i++) {
			let minDist = Infinity;
			for (const cent of centroids) {
				const dr = pixels[i * 3] - cent[0];
				const dg = pixels[i * 3 + 1] - cent[1];
				const db = pixels[i * 3 + 2] - cent[2];
				const d = dr * dr + dg * dg + db * db;
				if (d < minDist) minDist = d;
			}
			distances[i] = minDist;
			totalDist += minDist;
		}
		let r = Math.random() * totalDist;
		for (let i = 0; i < n; i++) {
			r -= distances[i];
			if (r <= 0) {
				centroids.push([
					pixels[i * 3],
					pixels[i * 3 + 1],
					pixels[i * 3 + 2],
				]);
				break;
			}
		}
	}

	// --- Iterative assignment / update ---
	for (let iter = 0; iter < maxIter; iter++) {
		// Assign
		for (let i = 0; i < n; i++) {
			const pi = i * 3;
			let minDist = Infinity;
			let best = 0;
			for (let c = 0; c < k; c++) {
				const cent = centroids[c];
				const dr = pixels[pi] - cent[0];
				const dg = pixels[pi + 1] - cent[1];
				const db = pixels[pi + 2] - cent[2];
				const d = dr * dr + dg * dg + db * db;
				if (d < minDist) {
					minDist = d;
					best = c;
				}
			}
			assignments[i] = best;
		}

		// Update centroids
		const sums = Array.from({ length: k }, () => [0, 0, 0]);
		populations.fill(0);
		for (let i = 0; i < n; i++) {
			const c = assignments[i];
			const pi = i * 3;
			sums[c][0] += pixels[pi];
			sums[c][1] += pixels[pi + 1];
			sums[c][2] += pixels[pi + 2];
			populations[c]++;
		}
		for (let c = 0; c < k; c++) {
			if (populations[c] > 0) {
				centroids[c] = [
					sums[c][0] / populations[c],
					sums[c][1] / populations[c],
					sums[c][2] / populations[c],
				];
			}
		}
	}

	return { centroids, populations };
}

// ---------- Main exporter ----------
async function getPrimaryColor(imageUrl, count = 30) {
	// 1. Decode & downsample
	let buffer;
	if (imageUrl.startsWith("http")) {
		buffer = await fetchImageBuffer(imageUrl);
	} else {
		const fs = require("fs").promises;
		buffer = await fs.readFile(imageUrl);
	}

	const { data, info } = await sharp(buffer)
		.resize(200, 200, { fit: "inside", kernel: sharp.kernel.nearest })
		.raw()
		.blur(11)
		.toBuffer({ resolveWithObject: true });

	const totalPixels = info.width * info.height;
	const pixels = new Float32Array(data.length);
	for (let i = 0; i < data.length; i++) pixels[i] = data[i] / 255;

	// 2. K-means (K = requested count)
	const { centroids, populations } = kmeans(pixels, count);

	// 3. Compute overall image brightness
	let totalLum = 0;
	for (let i = 0; i < pixels.length; i += 3) {
		totalLum += luminance(pixels[i], pixels[i + 1], pixels[i + 2]);
	}
	const avgLum = totalLum / totalPixels;

	// 4. Dynamic saturation weight
	let satWeight;
	if (avgLum < 0.25)
		satWeight = 0.1; // dark image → ignore saturation
	else if (avgLum > 0.6)
		satWeight = 2.0; // bright image → boost vibrancy
	else satWeight = 0.5 + (avgLum - 0.25) * 4;

	// 5. Score every centroid
	const scored = centroids.map((c, idx) => {
		const lum = luminance(c[0], c[1], c[2]);
		const sat = saturation(c[0], c[1], c[2]);
		const pop = populations[idx];
		// Base score: population * (1 + sat * weight)
		let score = pop * (1 + sat * satWeight);
		// Extra nudge for dark colours (ensures at least some dark candidates)
		if (lum < 0.4) score *= 1.2;
		return { r: c[0], g: c[1], b: c[2], lum, sat, pop, score };
	});

	scored.sort((a, b) => b.score - a.score);

	// 6. Select top K, but enforce ≥ 5 dark colours (lum < 0.4)
	let selected = scored.slice(0, count);
	let darkCount = selected.filter((c) => c.lum < 0.4).length;

	if (darkCount < 5) {
		// Get the best dark candidates from the rest
		const remaining = scored.slice(count);
		const darkCandidates = remaining
			.filter((c) => c.lum < 0.4)
			.sort((a, b) => b.pop - a.pop);

		const needed = Math.min(5 - darkCount, darkCandidates.length);
		// Replace the lowest-scoring selected colours (that are not dark)
		selected.sort((a, b) => a.score - b.score);
		let replaced = 0;
		for (let i = 0; i < selected.length && replaced < needed; i++) {
			if (selected[i].lum >= 0.4) {
				selected[i] = darkCandidates[replaced++];
			}
		}
		// Re-sort
		selected.sort((a, b) => b.score - a.score);
	}

	// 7. Fallback: if image has NO dark pixels, generate artificial dark shades
	const finalDark = selected.filter((c) => c.lum < 0.4);
	if (finalDark.length < 3) {
		const brightestVibrant = selected
			.filter((c) => c.sat > 0.5)
			.sort((a, b) => b.pop - a.pop)[0];

		if (brightestVibrant) {
			for (let i = 0; i < 3; i++) {
				const factor = 0.1 + i * 0.1;
				const dr = brightestVibrant.r * factor;
				const dg = brightestVibrant.g * factor;
				const db = brightestVibrant.b * factor;
				selected.push({
					r: dr,
					g: dg,
					b: db,
					lum: luminance(dr, dg, db),
					sat: saturation(dr, dg, db),
					pop: 1,
					score: 0,
				});
			}
			selected.sort((a, b) => b.score - a.score);
		}
	}

	// 8. Format output
	return selected.slice(0, count).map((c) => ({
		r: Math.round(c.r * 255),
		g: Math.round(c.g * 255),
		b: Math.round(c.b * 255),
		hex: toHex(c.r, c.g, c.b),
		luminance: c.lum,
		saturation: c.sat,
		population: c.pop,
	}));
}

module.exports = getPrimaryColor;
