module.exports = function isId(str) {
	const normalized = String(str).trim().toLowerCase();

	// Numeric ID lookup
	if (/^\d+$/.test(normalized)) {
		return true;
	}
	return false;
};
