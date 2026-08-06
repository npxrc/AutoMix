const fs = require('fs');
const MusicTempo = require('music-tempo');

module.exports = async function getSongBPM(file) {
    try {
        const buffer = fs.readFileSync(file);

        const audioBuffer = await decode(buffer);

        // Use first channel
        const samples = audioBuffer.getChannelData(0);

        const mt = new MusicTempo(samples);

        return Math.round(mt.tempo * 100) / 100;
    } catch (err) {
        console.error('Failed to detect BPM:', err);
        return 0;
    }
};