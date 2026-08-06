// LyricsViewer.js
export default class LyricsViewer {
	/**
	 * @param {Object} options
	 * @param {HTMLElement} options.container - DOM element where lyrics will be rendered.
	 * @param {HTMLAudioElement} [options.audio] - Audio element (optional, used only if you call syncWithAudio).
	 * @param {string[]} [options.contributors] - Array of contributor names (appended as last line).
	 * @param {number} [options.offsetTopFactor] - Factor for offset from top of container (0 to 1).
	 */
	constructor({
		container,
		audio = null,
		contributors = [],
		offsetTopFactor = 0.4,
	}) {
		this.container = container;
		this.audio = audio;
		this.contributors = contributors;
		this.offsetTopFactor = offsetTopFactor;

		// Core state
		this.entries = []; // { start, end, el, lineEl, id }
		this.lineElements = new Map(); // id -> DOM element
		this.lineRanges = []; // { start, end, lineEl }
		this.mode = "line"; // 'word' or 'line'

		// Playback state (internal timer)
		this.playbackState = {
			isPlaying: false,
			baseTime: 0,
			startedAt: 0,
			rate: 1,
			offset: 0,
			duration: null,
		};

		this.rafId = null;

		// External data stores
		this.translations = {}; // lang -> Map(id, translationText)
		this.currentLang = null;
		this.pronunciations = new Map(); // id -> { syllabic, romanized, korean }

		// Gap indicator DOM
		this.gapIndicator = null;

		// Bind public methods
		this.setTime = this.setTime.bind(this);
		this.play = this.play.bind(this);
		this.pause = this.pause.bind(this);
		this.destroy = this.destroy.bind(this);
		this.addTranslation = this.addTranslation.bind(this);
		this.showTranslation = this.showTranslation.bind(this);
		this.hideTranslation = this.hideTranslation.bind(this);
		this.addPronunciation = this.addPronunciation.bind(this);
		this.syncWithAudio = this.syncWithAudio.bind(this);
		this.setOffsetHeight = this.setOffsetHeight.bind(this);
	}

	// ---------- Public API ----------

	load(xmlString) {
		try {
			this._render(xmlString);
			setTimeout(() => {
				// find first line
				const firstLine = this.lineRanges[0];
				// scroll to the first line
				if (firstLine) {
					this._updateHighlight(firstLine.start);
				}
			}, 100);
		} catch (err) {
			console.warn("Lyrics parsing failed", err);
			this.container.innerHTML =
				'<div class="lyrics-error">⚠️ Could not load lyrics.</div>';
			this.container.classList.add("no-lyrics");
		}
	}

	setTime(time) {
		const safe = Number.isFinite(time) ? Math.max(0, time) : 0;
		this.playbackState.baseTime = safe;
		this.playbackState.startedAt = performance.now();
		this._updateHighlight(safe);
	}

	play() {
		if (this.playbackState.isPlaying) return;
		this.playbackState.isPlaying = true;
		this._startTimer();
	}

	pause() {
		if (!this.playbackState.isPlaying) return;
		const now = performance.now();
		this.playbackState.baseTime +=
			((now - this.playbackState.startedAt) / 1000) *
			this.playbackState.rate;
		this.playbackState.isPlaying = false;
		this._stopTimer();
	}

	setRate(rate) {
		const safe = Number.isFinite(rate) && rate > 0 ? rate : 1;
		const current = this._getCurrentTime();
		this.playbackState.baseTime = current;
		this.playbackState.startedAt = performance.now();
		this.playbackState.rate = safe;
		this._updateHighlight(current);
	}

	setOffset(offset) {
		const safe = Number.isFinite(offset) ? offset : 0;
		this.playbackState.offset = safe;
		this._updateHighlight(this._getCurrentTime());
	}

	addTranslation(lang, lines) {
		const map = new Map();
		for (const item of lines) {
			if (item.id && item.translation) {
				map.set(String(item.id), item.translation);
			}
		}
		this.translations[lang] = map;
		if (this.currentLang === lang) {
			this.showTranslation(lang);
		}
	}

	showTranslation(lang) {
		this.currentLang = lang;
		const map = this.translations[lang];
		if (!map) {
			console.warn(`No translation data for language: ${lang}`);
			return;
		}
		// Remove old translation elements
		this.container
			.querySelectorAll(".lyrics-translation")
			.forEach((el) => el.remove());
		this.container
			.querySelectorAll(".lyrics-translation.ad-lib-translation")
			.forEach((el) => el.remove());

		for (const [id, translationText] of map) {
			const lineEl = this.lineElements.get(id);
			if (!lineEl) continue;
			const sourceText = (lineEl.textContent || "").trim();
			if (sourceText === translationText.trim()) continue;
			if (lineEl.querySelector(".lyrics-translation")) continue;

			this._applyTranslationToLine(lineEl, translationText);
		}
	}

	hideTranslation() {
		this.currentLang = null;
		this.container
			.querySelectorAll(".lyrics-translation")
			.forEach((el) => el.remove());
		this.container
			.querySelectorAll(".lyrics-translation.ad-lib-translation")
			.forEach((el) => el.remove());
	}

	addPronunciation(items) {
		for (const item of items) {
			if (item.id && item.pronunciation) {
				this.pronunciations.set(String(item.id), item.pronunciation);
			}
		}
		for (const [id, pron] of this.pronunciations) {
			const el = this.lineElements.get(id);
			if (!el) continue;
			if (
				el.querySelector(".lyrics-pronunciation") ||
				el.querySelector(".lyrics-pronunciation-word")
			) {
				continue;
			}
			this._applyPronunciationToElement(el, id, pron);
		}
	}

	syncWithAudio(active = true) {
		if (!this.audio) {
			console.warn("No audio element provided to sync with.");
			return;
		}
		if (active) {
			this._stopTimer();
			this.playbackState.isPlaying = false;
			this._audioHandler = () => {
				if (this.audio) {
					this.setTime(this.audio.currentTime);
				}
			};
			this.audio.addEventListener("timeupdate", this._audioHandler);
		} else {
			if (this._audioHandler) {
				this.audio.removeEventListener(
					"timeupdate",
					this._audioHandler
				);
				this._audioHandler = null;
			}
		}
	}

	destroy() {
		this._stopTimer();
		if (this._audioHandler && this.audio) {
			this.audio.removeEventListener("timeupdate", this._audioHandler);
			this._audioHandler = null;
		}
		this.container.innerHTML = "";
		this.entries = [];
		this.lineElements.clear();
		this.lineRanges = [];
		if (this.gapIndicator) {
			this.gapIndicator.remove();
			this.gapIndicator = null;
		}
	}

	// ---------- Internal helpers ----------

	_getCurrentTime() {
		if (!this.playbackState.isPlaying) return this.playbackState.baseTime;
		const now = performance.now();
		return (
			this.playbackState.baseTime +
			((now - this.playbackState.startedAt) / 1000) *
				this.playbackState.rate
		);
	}

	_startTimer() {
		if (this.rafId) return;
		this.playbackState.startedAt = performance.now();
		const tick = () => {
			if (!this.playbackState.isPlaying) {
				this.rafId = null;
				return;
			}
			const time = this._getCurrentTime();
			this._updateHighlight(time);
			this.rafId = requestAnimationFrame(tick);
		};
		this.rafId = requestAnimationFrame(tick);
	}

	_stopTimer() {
		if (this.rafId) {
			cancelAnimationFrame(this.rafId);
			this.rafId = null;
		}
	}

	// ---------- Rendering ----------

	_render(xmlString) {
		console.log(this.audio.duration);

		const parser = new DOMParser();
		const doc = parser.parseFromString(xmlString, "text/xml");
		const ttEl = doc.querySelector("tt");
		if (!ttEl) throw new Error("Invalid TTML: missing <tt> element.");

		const timingAttr =
			ttEl.getAttribute("itunes:timing") || ttEl.getAttribute("timing");
		this.mode =
			timingAttr && timingAttr.toLowerCase() === "word" ? "word" : "line";

		// Reset state
		this.entries = [];
		this.lineElements.clear();
		this.lineRanges = [];
		this.container.innerHTML = "";
		this.container.classList.remove(
			"no-lyrics",
			"word-timing",
			"line-timing"
		);
		this.container.classList.add(
			this.mode === "word" ? "word-timing" : "line-timing"
		);

		// Extract embedded translations
		const embeddedTranslations = new Map();
		const translationEl = doc.querySelector('translation[type="subtitle"]');
		if (translationEl) {
			Array.from(translationEl.querySelectorAll("text")).forEach(
				(textEl) => {
					const forId = textEl.getAttribute("for");
					const text = textEl.textContent;
					if (forId && text) embeddedTranslations.set(forId, text);
				}
			);
		}

		// Parse lines
		const pEls = Array.from(doc.querySelectorAll("body p, body div p"));
		const lines = pEls.map((pEl, idx) => ({
			id:
				pEl.getAttribute("xml:id") ||
				pEl.getAttribute("itunes:key") ||
				String(idx),
			text: this._normalizeText(pEl.textContent || "") || "♪",
			agent: pEl.getAttribute("ttm:agent") || "v1",
			begin: this._parseTime(pEl.getAttribute("begin")),
			end: this._parseTime(pEl.getAttribute("end")),
			spans: Array.from(pEl.querySelectorAll("span[begin]")),
		}));

		// Separate legacy translation lines (-tr)
		const pendingTranslations = [];
		const realLines = [];
		for (const line of lines) {
			if (String(line.id).endsWith("-tr")) {
				pendingTranslations.push(line);
			} else {
				realLines.push(line);
			}
		}

		let lastRealEnd = 0;

		for (const line of realLines) {
			const lineEl = this._createLineElement(line);
			this.container.appendChild(lineEl);
			this.lineElements.set(String(line.id), lineEl);

			// Store line timing for range detection
			const start =
				line.begin ??
				this._parseTime(line.spans[0]?.getAttribute("begin"));
			const end =
				line.end ??
				this._parseTime(
					line.spans[line.spans.length - 1]?.getAttribute("end")
				);

			if (start !== null && end !== null) {
				lineEl.dataset.lineStart = start;
				lineEl.dataset.lineEnd = end;
				this.lineRanges.push({ start, end, lineEl });
				lastRealEnd = Math.max(lastRealEnd, end);

				// IMPORTANT FIX: Add line-level entries for BOTH modes
				// For word mode, we still need line-level tracking for active-line class
				this.entries.push({
					start,
					end,
					el: lineEl,
					lineEl,
					id: String(line.id),
					isLine: true, // Mark as line entry
				});
			}
		}

		// Add contributors as a last line
		if (this.contributors.length > 0) {
			const text = `Written by: ${this.contributors.join(", ")}`;
			const startTime = lastRealEnd;
			const lineEl = document.createElement("div");
			lineEl.className = "lyrics-line contributor-line";
			lineEl.textContent = text;
			lineEl.setAttribute("data-line-start", String(startTime));
			lineEl.setAttribute("data-line-end", "Infinity");
			this.container.appendChild(lineEl);
			const id = "contributors";
			this.lineElements.set(id, lineEl);
			this.lineRanges.push({ start: startTime, end: Infinity, lineEl });
			this.entries.push({
				start: startTime,
				end: Infinity,
				el: lineEl,
				lineEl,
				id,
				isLine: true,
			});
		}

		// Sort lineRanges by start time
		this.lineRanges.sort((a, b) => a.start - b.start);
		this.entries.sort((a, b) => a.start - b.start);

		// Apply embedded translations if no external language is active
		if (!this.currentLang) {
			for (const [id, translationText] of embeddedTranslations) {
				const lineEl = this.lineElements.get(id);
				if (lineEl && !lineEl.querySelector(".lyrics-translation")) {
					this._applyTranslationToLine(lineEl, translationText);
				}
			}
		}

		// Apply pending -tr translations
		for (const line of pendingTranslations) {
			const origId = String(line.id).split("-tr")[0];
			const lineEl = this.lineElements.get(origId);
			if (lineEl && !lineEl.querySelector(".lyrics-translation")) {
				this._applyTranslationToLine(lineEl, line.text);
			}
		}

		// Apply stored pronunciations
		for (const [id, pron] of this.pronunciations) {
			const el = this.lineElements.get(id);
			if (
				el &&
				!el.querySelector(".lyrics-pronunciation") &&
				!el.querySelector(".lyrics-pronunciation-word")
			) {
				this._applyPronunciationToElement(el, id, pron);
			}
		}

		// Re-apply current translation if any
		if (this.currentLang && this.translations[this.currentLang]) {
			this.showTranslation(this.currentLang);
		}

		// Initial highlight
		const initTime = this._getCurrentTime();
		this._updateHighlight(initTime);

		console.log("setting scrollTop to 0");
		this.container.scrollTop = 0;
	}

	_createLineElement(line) {
		const lineEl = document.createElement("div");
		lineEl.className = "lyrics-line";
		lineEl.setAttribute("data-id", String(line.id));
		lineEl.setAttribute("data-agent", line.agent);

		const textEl = document.createElement("div");
		textEl.className = "lyrics-text";
		lineEl.appendChild(textEl);

		const adLibTextEl = document.createElement("div");
		adLibTextEl.className = "lyrics-text ad-lib";
		adLibTextEl.style.fontSize = "0.7em";
		adLibTextEl.style.opacity = "0.8";
		adLibTextEl.style.display = "block";
		let hasAdLib = false;

		const isWordTiming = this.mode === "word";

		if (isWordTiming && line.spans.length) {
			let inParentheses = false;
			let prevWordEl = null;
			let prevHadSeparator = true;
			let wordIndex = 0; // ← FIX: assign a proper index

			for (const spanEl of line.spans) {
				let wordText =
					this._normalizeText(spanEl.textContent || "") || "♪";
				if (wordText.includes("(")) {
					inParentheses = true;
					hasAdLib = true;
				}
				const targetContainer = inParentheses ? adLibTextEl : textEl;

				const wordEl = document.createElement("span");
				wordEl.className = "lyrics-word";
				wordEl.textContent = wordText.replace(/[()]/g, "");
				wordEl.dataset.wordIndex = String(wordIndex++); // ← set index
				targetContainer.appendChild(wordEl);

				if (wordText.includes(")")) inParentheses = false;

				if (prevWordEl && !prevHadSeparator) {
					prevWordEl.classList.add("joined-right");
					wordEl.classList.add("joined-left");
				}

				const start = this._parseTime(spanEl.getAttribute("begin"));
				const end = this._parseTime(spanEl.getAttribute("end"));
				if (start !== null && end !== null) {
					wordEl.style.setProperty("--duration", `${end - start}s`);
					// --delay is not used – removed
					if (end - start >= 2) wordEl.classList.add("long-word");

					this.entries.push({
						start,
						end,
						el: wordEl,
						lineEl,
						id: `${line.id}-${wordIndex - 1}`,
					});
				}

				const hasSeparator = this._hasWordSeparator(spanEl);
				if (hasSeparator)
					targetContainer.appendChild(document.createTextNode(" "));

				prevWordEl = wordEl;
				prevHadSeparator = hasSeparator;
			}

			if (hasAdLib) lineEl.appendChild(adLibTextEl);
		} else {
			// Line mode
			const mainMatch = line.text.match(/^([^(]+)(\(.*\))?(.*)$/);
			if (mainMatch && mainMatch[2]) {
				textEl.textContent = (
					mainMatch[1] + (mainMatch[3] || "")
				).trim();
				adLibTextEl.textContent = mainMatch[2]
					.replace(/[()]/g, "")
					.trim();
				lineEl.appendChild(adLibTextEl);
			} else {
				textEl.textContent = line.text;
			}
		}

		return lineEl;
	}

	// ---------- Highlight update (refactored) ----------

	// ---------- Highlight update (fixed) ----------

	_updateHighlight(time) {
		const effective = time + this.playbackState.offset;

		// --- Reset states ---
		if (this.mode === "word") {
			const allWords = this.container.querySelectorAll(".lyrics-word");
			for (const word of allWords) {
				word.classList.remove("active", "passed");
			}
		}

		// --- Update line-level active-line / passed ---
		this._updateLineActiveState(effective);

		// --- Update word-level active / passed (word mode only) ---
		if (this.mode === "word") {
			this._updateWordStates(effective);
		}

		// --- Gap indicator and pre-active line ---
		this._updateGapAndPreActive(effective);

		// --- Scroll latest active entry into view ---
		this._scrollToActive(effective);
	}

	_updateLineActiveState(time) {
		for (const lineEl of this.lineElements.values()) {
			const start = Number(lineEl.dataset.lineStart);
			const end = Number(lineEl.dataset.lineEnd);
			if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

			let isActive = false;
			let isPassed = false;

			if (this.mode === "word") {
				// Word-timing: line is active if it contains an active word
				isActive = lineEl.querySelector(".lyrics-word.active") !== null;
				// Also check if all words in the line have passed
				const words = lineEl.querySelectorAll(".lyrics-word");
				if (words.length > 0) {
					const allPassed = Array.from(words).every((w) =>
						w.classList.contains("passed")
					);
					if (allPassed && !isActive) {
						isPassed = true;
					}
				} else {
					// No words, use line timing
					isActive = time >= start && time <= end;
					isPassed = end < time;
				}
			} else {
				// Line-timing: line is active if time is within its range
				isActive = time >= start && time <= end;
				isPassed = end < time && !isActive;
			}

			lineEl.classList.toggle("active-line", isActive);
			lineEl.classList.toggle("passed", isPassed);
		}
	}

	_updateWordStates(time) {
		// Entries here are all word entries (only in word mode)
		for (const entry of this.entries) {
			if (time >= entry.start && time <= entry.end) {
				entry.el.classList.add("active");
				entry.el.classList.remove("passed");
			} else if (entry.end < time) {
				entry.el.classList.add("passed");
				entry.el.classList.remove("active");
			} else {
				// Word hasn't started yet
				entry.el.classList.remove("active", "passed");
			}
		}
	}

	_updateGapAndPreActive(time) {
		// Find next line (from lineRanges)
		let nextLine = null;
		for (const range of this.lineRanges) {
			if (range.start > time) {
				nextLine = range;
				break;
			}
		}

		// Clean up previous pre-active styling
		for (const line of this.lineElements.values()) {
			line.classList.remove("pre-active");
		}

		// Check if any line is currently active
		const hasActiveLine =
			this.container.querySelector(".lyrics-line.active-line") !== null;

		if (nextLine) {
			const gap = nextLine.start - time;

			// ONLY make pre-active when we are close AND the current line is completely finished
			if (gap <= 0.75 && gap >= 0 && !hasActiveLine) {
				nextLine.lineEl.classList.add("pre-active");
				this._hideGapIndicator();
			} else if (gap > 7.5) {
				// Show gap indicator when far from next line
				const progress = Math.max(
					0,
					Math.min(1, 1 - (gap - 0.75) / 7.5)
				);
				this._showGapIndicator(progress);
			} else {
				this._hideGapIndicator();
			}
		} else {
			this._hideGapIndicator();
		}
	}

	_scrollToActive(time) {
		let target = null;
		let latestStartTime = -Infinity;

		// 1. Scroll to the active line (highest priority)
		const activeLines = this.container.querySelectorAll(
			".lyrics-line.active-line"
		);
		for (const line of activeLines) {
			const start = Number(line.dataset.lineStart);
			if (start > latestStartTime) {
				latestStartTime = start;
				target = line;
			}
		}

		// 2. try to scroll to .lyrics-line.active
		const activeLine = this.container.querySelectorAll(
			".lyrics-line.active"
		);
		if (activeLine && activeLine.length > 0) {
			target = activeLine[activeLine.length - 1];
		}

		// 3. If no active line, scroll to the pre-active line
		if (!target) {
			target = this.container.querySelector(".lyrics-line.pre-active");
			if (target) {
			}
		}

		// Execute a single smooth scroll
		if (target) {
			const container = this.container;

			// Position line at 40% down from the top of the visible area
			const targetOffset =
				container.clientHeight * this.offsetTopFactor || 0.4;

			const targetScroll =
				target.offsetTop - targetOffset + target.offsetHeight / 2;

			container.scrollTo({
				top: Math.max(0, targetScroll),
				behavior: "smooth",
			});
		}
	}

	// ---------- Gap indicator ----------

	_ensureGapIndicator() {
		if (!this.gapIndicator) {
			this.gapIndicator = document.createElement("div");
			this.gapIndicator.className = "lyrics-gap-indicator";
			for (let i = 0; i < 3; i++) {
				const dot = document.createElement("span");
				dot.className = "gap-dot";
				this.gapIndicator.appendChild(dot);
			}
			this.container.appendChild(this.gapIndicator);
		}
		return this.gapIndicator;
	}

	_showGapIndicator(progress) {
		const el = this._ensureGapIndicator();
		const dot1 = Math.min(1, progress * 3);
		const dot2 = Math.min(1, Math.max(0, (progress - 0.33) * 3));
		const dot3 = Math.min(1, Math.max(0, (progress - 0.66) * 3));
		const dots = el.querySelectorAll(".gap-dot");
		if (dots.length === 3) {
			dots[0].style.opacity = dot1;
			dots[1].style.opacity = dot2;
			dots[2].style.opacity = dot3;
		}
		el.style.display = "flex";
	}

	_hideGapIndicator() {
		if (this.gapIndicator) {
			this.gapIndicator.style.display = "none";
		}
	}

	// ---------- Translation / Pronunciation helpers ----------

	_applyTranslationToLine(lineEl, translationText) {
		const mainMatch = translationText.match(/^([^(]+)(\(.*\))?(.*)$/);
		if (mainMatch && mainMatch[2]) {
			const mainTranslate = (mainMatch[1] + (mainMatch[3] || "")).trim();
			const adLibTranslate = mainMatch[2].replace(/[()]/g, "").trim();

			const mainEl = document.createElement("div");
			mainEl.className = "lyrics-translation";
			mainEl.textContent = mainTranslate;
			const mainTextEl = lineEl.querySelector(
				".lyrics-text:not(.ad-lib)"
			);
			if (mainTextEl) mainTextEl.after(mainEl);
			else lineEl.appendChild(mainEl);

			const adLibEl = document.createElement("div");
			adLibEl.className = "lyrics-translation ad-lib-translation";
			adLibEl.style.fontSize = "0.6em";
			adLibEl.style.opacity = "0.7";
			adLibEl.textContent = adLibTranslate;
			const adLibTextEl = lineEl.querySelector(".lyrics-text.ad-lib");
			if (adLibTextEl) adLibTextEl.after(adLibEl);
			else lineEl.appendChild(adLibEl);
		} else {
			const el = document.createElement("div");
			el.className = "lyrics-translation";
			el.textContent = translationText;
			lineEl.appendChild(el);
		}
	}

	_applyPronunciationToElement(el, id, pron) {
		const display = pron.syllabic || pron.romanized || pron.korean;
		if (!display) return;

		const target = el.querySelector(".lyrics-word") ? el : el;
		const className =
			target === el
				? "lyrics-pronunciation"
				: "lyrics-pronunciation-word";

		const pronEl = document.createElement("div");
		pronEl.className = className;
		pronEl.textContent = display;
		target.appendChild(pronEl);
	}

	// ---------- Set Contributors ----------
	_setContributors(contributors) {
		this.contributors = contributors;
	}

	setOffsetHeight(factor) {
		if (typeof factor === "number" && factor >= 0 && factor <= 1) {
			this.offsetTopFactor = factor;
		} else {
			console.warn(
				"setOffsetHeight expects a number between 0 and 1. Ignoring invalid value."
			);
		}
	}

	// ---------- Static helpers ----------

	_parseTime(raw) {
		if (raw === null || raw === undefined) return null;
		if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
		const cleaned = String(raw).trim();
		if (!cleaned) return null;
		if (/^\d+(\.\d+)?$/.test(cleaned)) {
			const num = parseFloat(cleaned);
			return Number.isFinite(num) ? num : null;
		}
		if (!cleaned.includes(":")) return null;
		const parts = cleaned.split(":").map((p) => parseFloat(p));
		if (parts.some((p) => !Number.isFinite(p))) return null;
		return parts.reduce((acc, part) => acc * 60 + part, 0);
	}

	_normalizeText(text) {
		return String(text || "")
			.replace(/\s+/g, " ")
			.trim();
	}

	_hasWordSeparator(spanEl) {
		const next = spanEl.nextSibling;
		if (!next) return true;
		if (next.nodeType === Node.TEXT_NODE) {
			return /\s/.test(next.nodeValue || "");
		}
		return false;
	}
}
