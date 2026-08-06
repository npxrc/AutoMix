#!/usr/bin/env python3
"""
Optimized Full-featured audio analysis for AutoMix.
Reduced computation time through caching and parameter tuning.
"""

import sys
import json
import warnings
import traceback
from pathlib import Path
import numpy as np
import scipy.signal
import librosa
import pyloudnorm as pyln
from librosa import effects, feature, onset, beat, util

# Try to import segmentation (newer librosa)
try:
    from librosa import segments
    HAS_SEGMENTS = True
except ImportError:
    HAS_SEGMENTS = False

# Suppress deprecation warnings
warnings.filterwarnings("ignore", category=UserWarning)
warnings.filterwarnings("ignore", category=FutureWarning)

# ----------------------------------------------------------------------
# Constants - Optimized for speed
# ----------------------------------------------------------------------
HOP_LENGTH = 512
FRAME_LENGTH = 2048
N_MELS = 128
N_MFCC = 13
BEATS_PER_BAR = 4
PHRASE_BARS = 8
MIN_SECTION_DURATION = 4.0
TRANSITION_BEATS = [16, 8, 4]

# Frequency bands (Hz) for spectralOverTime
BANDS = {
    'sub': (20, 150),
    'low': (150, 400),
    'mid': (400, 2000),
    'high': (2000, 20000)
}

# ----------------------------------------------------------------------
# Caching decorator
# ----------------------------------------------------------------------
def cached_property(func):
    """Simple property caching decorator"""
    attr_name = '_' + func.__name__
    @property
    def wrapper(self):
        if not hasattr(self, attr_name):
            setattr(self, attr_name, func(self))
        return getattr(self, attr_name)
    return wrapper

# ----------------------------------------------------------------------
# Helpers: NumPy serialisation
# ----------------------------------------------------------------------
def to_serializable(obj):
    """Recursively convert numpy types to Python native types."""
    if isinstance(obj, (np.floating, float)):
        return float(obj)
    elif isinstance(obj, (np.integer, int)):
        return int(obj)
    elif isinstance(obj, (np.bool_, bool)):
        return bool(obj)
    elif isinstance(obj, np.ndarray):
        return to_serializable(obj.tolist())
    elif isinstance(obj, list):
        return [to_serializable(item) for item in obj]
    elif isinstance(obj, dict):
        return {k: to_serializable(v) for k, v in obj.items()}
    elif isinstance(obj, tuple):
        return [to_serializable(item) for item in obj]
    else:
        return obj

def safe_mean(arr):
    """Return mean, or 0.0 if empty or all NaN."""
    arr = np.array(arr)
    if arr.size == 0 or np.all(np.isnan(arr)):
        return 0.0
    return float(np.nanmean(arr))

# ----------------------------------------------------------------------
# Audio loading
# ----------------------------------------------------------------------
def load_audio(file_path, target_sr=None):
    """Load mono audio with optional resampling to speed up processing."""
    try:
        # Resample to 22050 Hz for faster processing (good enough for features)
        if target_sr is None:
            target_sr = 22050
        y, sr = librosa.load(file_path, sr=target_sr, mono=True)
        return y, sr, len(y) / sr
    except Exception as e:
        raise RuntimeError(f"Failed to load audio: {e}")

# ----------------------------------------------------------------------
# AudioAnalyzer class with caching
# ----------------------------------------------------------------------
class AudioAnalyzer:
    """Optimized audio analyzer with caching of expensive computations."""
    
    def __init__(self, y, sr):
        self.y = y
        self.sr = sr
        self.duration = len(y) / sr
        
        # Cache dictionary for expensive operations
        self._cache = {}
    
    @cached_property
    def stft(self):
        """Compute STFT once and cache it."""
        return librosa.stft(self.y, hop_length=HOP_LENGTH)
    
    @cached_property
    def stft_magnitude(self):
        """Magnitude of STFT."""
        return np.abs(self.stft)
    
    @cached_property
    def harmonic(self):
        """Harmonic component via HPSS."""
        harmonic, _ = effects.hpss(self.y)
        return harmonic
    
    @cached_property
    def percussive(self):
        """Percussive component via HPSS."""
        _, percussive = effects.hpss(self.y)
        return percussive
    
    @cached_property
    def rms(self):
        """RMS energy per frame."""
        return feature.rms(y=self.y, frame_length=FRAME_LENGTH, hop_length=HOP_LENGTH)[0]
    
    @cached_property
    def onset_env(self):
        """Onset strength envelope."""
        return onset.onset_strength(y=self.y, sr=self.sr, hop_length=HOP_LENGTH)
    
    @cached_property
    def onset_times(self):
        """Onset times."""
        onset_frames = onset.onset_detect(y=self.y, sr=self.sr, hop_length=HOP_LENGTH, units='frames')
        return librosa.frames_to_time(onset_frames, sr=self.sr, hop_length=HOP_LENGTH)
    
    @cached_property
    def chroma(self):
        """Chroma features."""
        return feature.chroma_cqt(y=self.harmonic, sr=self.sr, n_chroma=12)
    
    @cached_property
    def mfcc(self):
        """MFCC features for segmentation."""
        return feature.mfcc(y=self.y, sr=self.sr, n_mfcc=N_MFCC, hop_length=HOP_LENGTH)
    
    @cached_property
    def spectral_centroid(self):
        """Spectral centroid per frame."""
        return feature.spectral_centroid(y=self.y, sr=self.sr, hop_length=HOP_LENGTH)[0]
    
    @cached_property
    def vocal_ratio(self):
        """Vocal presence ratio (2-4 kHz band energy / total energy)."""
        # Use cached STFT magnitude
        D_mag = self.stft_magnitude
        freqs = librosa.fft_frequencies(sr=self.sr)
        
        # Find indices for 2-4 kHz
        idx_low = np.argmax(freqs >= 2000)
        idx_high = np.argmax(freqs >= 4000)
        if idx_high == 0:
            idx_high = len(freqs)
        
        # Calculate band energy ratios
        band_energy = np.sum(D_mag[idx_low:idx_high, :]**2, axis=0)
        total_energy = np.sum(D_mag**2, axis=0)
        
        ratio = band_energy / (total_energy + 1e-10)
        return np.clip(ratio, 0.0, 1.0)
    
    @cached_property
    def times_frames(self):
        """Time for each frame."""
        return librosa.frames_to_time(np.arange(len(self.rms)), sr=self.sr, hop_length=HOP_LENGTH)

# ----------------------------------------------------------------------
# Tempo and beats (optimized)
# ----------------------------------------------------------------------
def compute_tempo_and_beats(y, sr):
    """
    Returns:
      bpm (float), bpm_confidence (float),
      beat_times (list), downbeat_times (list)
    """
    try:
        # Use start_bpm instead of min_tempo/max_tempo
        tempo, beat_frames = beat.beat_track(
            y=y, 
            sr=sr, 
            units='frames',
            hop_length=HOP_LENGTH,
            start_bpm=120.0,  # Start with common BPM
            tightness=100,    # Default tightness
            trim=True         # Trim silence
        )
        
        if isinstance(tempo, np.ndarray):
            tempo = float(tempo[0]) if len(tempo) > 0 else 120.0
        else:
            tempo = float(tempo)

        # Convert frames to time
        beat_times = librosa.frames_to_time(beat_frames, sr=sr, hop_length=HOP_LENGTH).tolist()

        # Compute confidence faster
        if len(beat_times) > 2:
            intervals = np.diff(beat_times)
            cv = np.std(intervals) / (np.mean(intervals) + 1e-6)
            confidence = max(0.0, min(1.0, 1.0 - cv)) if cv > 1e-6 else 1.0
        else:
            confidence = 0.5

        # Downbeats: every 4th beat
        downbeat_times = beat_times[::BEATS_PER_BAR] if len(beat_times) >= BEATS_PER_BAR else beat_times

        return tempo, confidence, beat_times, downbeat_times

    except Exception as e:
        print(f"ERROR in compute_tempo_and_beats: {e}", file=sys.stderr)
        return 120.0, 0.0, [], []

# ----------------------------------------------------------------------
# Key detection (optimized)
# ----------------------------------------------------------------------
def estimate_key(analyzer):
    """
    Returns: (key_name, camelot_code, confidence)
    key_name: e.g. "C major"
    """
    try:
        # Use cached chroma
        chroma = analyzer.chroma
        chroma_avg = np.mean(chroma, axis=1)

        # Krumhansl-Schmuckler profiles
        major_profile = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09,
                                  2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
        minor_profile = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53,
                                  2.54, 4.75, 3.98, 2.69, 3.34, 3.17])

        keys = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
        scores = []
        for i in range(12):
            # Major
            corr_major = np.corrcoef(np.roll(major_profile, i), chroma_avg)[0, 1]
            if not np.isnan(corr_major):
                scores.append(('major', keys[i], corr_major))
            # Minor
            corr_minor = np.corrcoef(np.roll(minor_profile, i), chroma_avg)[0, 1]
            if not np.isnan(corr_minor):
                scores.append(('minor', keys[i], corr_minor))

        if not scores:
            return "C major", "8B", 0.0

        scores.sort(key=lambda x: x[2], reverse=True)
        best_scale, best_key, confidence = scores[0]
        confidence = max(0.0, min(1.0, (confidence + 1) / 2))

        key_name = f"{best_key} {best_scale}"
        camelot = key_to_camelot(best_key, best_scale)
        return key_name, camelot, confidence

    except Exception as e:
        print(f"ERROR in estimate_key: {e}", file=sys.stderr)
        return "C major", "8B", 0.0

def key_to_camelot(note, scale):
    """Convert note and scale to Camelot notation."""
    major_map = {
        'C': '8B', 'G': '9B', 'D': '10B', 'A': '11B',
        'E': '12B', 'B': '1B', 'F#': '2B', 'C#': '3B',
        'G#': '4B', 'D#': '5B', 'A#': '6B', 'F': '7B'
    }
    minor_map = {
        'A': '8A', 'E': '9A', 'B': '10A', 'F#': '11A',
        'C#': '12A', 'G#': '1A', 'D#': '2A', 'A#': '3A',
        'F': '4A', 'C': '5A', 'G': '6A', 'D': '7A'
    }
    if scale == 'major':
        return major_map.get(note, 'unknown')
    elif scale == 'minor':
        return minor_map.get(note, 'unknown')
    else:
        return 'unknown'

# ----------------------------------------------------------------------
# Loudness (LUFS, peak, crest factor, dynamic range)
# ----------------------------------------------------------------------
def compute_loudness(y, sr):
    """Return dict with lufs, peak_db, crest_factor_db, dynamic_range_lufs."""
    try:
        meter = pyln.Meter(sr)
        lufs = meter.integrated_loudness(y)
        if np.isnan(lufs) or np.isinf(lufs):
            lufs = -40.0
    except:
        lufs = -40.0

    peak_amp = np.max(np.abs(y))
    peak_db = 20 * np.log10(max(peak_amp, 1e-10))
    rms = np.sqrt(np.mean(y**2))
    crest = peak_amp / max(rms, 1e-10)
    crest_db = 20 * np.log10(max(crest, 1e-10))

    try:
        lra = meter.loudness_range(y)
        if np.isnan(lra) or np.isinf(lra):
            lra = 0.0
    except:
        lra = 0.0

    return {
        'lufs': round(lufs, 1),
        'peak': round(peak_db, 1),
        'crestFactorDb': round(crest_db, 1),
        'dynamicRangeLufs': round(lra, 1)
    }

# ----------------------------------------------------------------------
# Trim (silence detection)
# ----------------------------------------------------------------------
def compute_trim(y, sr, beat_times):
    """Return trim info: start_silence, end_silence, intro_beat_count, outro_beat_count."""
    try:
        y_trimmed, idx = effects.trim(y, top_db=30, frame_length=FRAME_LENGTH, hop_length=HOP_LENGTH)
        start_silence = idx[0] / sr
        end_silence = (len(y) - idx[1]) / sr

        downbeats = beat_times[::BEATS_PER_BAR] if len(beat_times) >= BEATS_PER_BAR else beat_times
        if downbeats and len(beat_times) > 0:
            first_downbeat = downbeats[0]
            intro_beats = sum(1 for b in beat_times if b < first_downbeat)
        else:
            intro_beats = 0

        if downbeats and len(beat_times) > 0:
            last_downbeat = downbeats[-1]
            outro_beats = sum(1 for b in beat_times if b > last_downbeat)
        else:
            outro_beats = 0

        return {
            'startSilenceSeconds': round(start_silence, 3),
            'endSilenceSeconds': round(end_silence, 3),
            'introBeatCount': int(intro_beats),
            'outroBeatCount': int(outro_beats)
        }
    except Exception as e:
        print(f"ERROR in compute_trim: {e}", file=sys.stderr)
        return {'startSilenceSeconds': 0.0, 'endSilenceSeconds': 0.0, 'introBeatCount': 0, 'outroBeatCount': 0}

# ----------------------------------------------------------------------
# Structural: bars, phrases, sections (optimized)
# ----------------------------------------------------------------------
def compute_structural(analyzer, beat_times, downbeats):
    """
    Returns:
      bars: list of downbeat times
      phrases: list of dicts {start, end, barCount, label}
      sections: list of dicts {start, end, label, confidence}
    """
    y, sr = analyzer.y, analyzer.sr
    bars = downbeats

    # Phrases: group bars into phrases
    phrases = []
    if len(bars) >= PHRASE_BARS:
        num_phrases = len(bars) // PHRASE_BARS
        for i in range(num_phrases):
            start_idx = i * PHRASE_BARS
            end_idx = min((i+1)*PHRASE_BARS, len(bars))
            start_time = bars[start_idx]
            end_time = bars[end_idx-1]
            bar_count = end_idx - start_idx
            phrases.append({
                'start': round(start_time, 2),
                'end': round(end_time, 2),
                'barCount': bar_count,
                'label': 'unknown'
            })
    else:
        phrases = [{
            'start': bars[0] if bars else 0.0,
            'end': bars[-1] if bars else 0.0,
            'barCount': len(bars),
            'label': 'unknown'
        }]

    # Sections - use simpler faster segmentation
    sections = []
    try:
        # Use cached MFCC
        mfcc = analyzer.mfcc
        
        if HAS_SEGMENTS and len(mfcc.T) > 8:
            # Use agglomerative with fewer segments for speed
            segment_boundaries = segments.agglomerative(mfcc.T, n_segments=6, min_segment_duration=1.0)
            times = librosa.frames_to_time(segment_boundaries, sr=sr, hop_length=HOP_LENGTH).tolist()
        else:
            # Faster fallback: energy-based segmentation
            rms = analyzer.rms
            times_rms = analyzer.times_frames
            
            # Simple threshold-based segmentation
            energy_threshold = np.mean(rms) + 0.3 * np.std(rms)
            crossings = np.where(np.diff((rms > energy_threshold).astype(int)) != 0)[0]
            times = [0.0] + [times_rms[c] for c in crossings] + [len(y)/sr]
            times = sorted(set([t for t in times if t > 0]))
            
            if len(times) < 3:
                times = np.linspace(0, len(y)/sr, 5).tolist()

        # Build sections from boundaries
        prev_time = 0.0
        for t in times:
            if t > prev_time + MIN_SECTION_DURATION:
                sections.append({'start': round(prev_time, 2), 'end': round(t, 2), 'label': 'unknown', 'confidence': 0.5})
                prev_time = t
        if prev_time < len(y)/sr:
            sections.append({'start': round(prev_time, 2), 'end': round(len(y)/sr, 2), 'label': 'unknown', 'confidence': 0.5})

        # Label sections using energy
        rms = analyzer.rms
        times_rms = analyzer.times_frames
        energies = []
        for sec in sections:
            mask = (times_rms >= sec['start']) & (times_rms < sec['end'])
            if np.any(mask):
                energies.append(np.mean(rms[mask]))
            else:
                energies.append(0.0)

        if len(sections) >= 2:
            sections[0]['label'] = 'intro'
            sections[-1]['label'] = 'outro'

        if len(sections) > 2:
            mean_energy = np.mean(energies[1:-1]) if len(energies[1:-1]) > 0 else 0.0
            for i, sec in enumerate(sections[1:-1]):
                if energies[i+1] > mean_energy * 1.2:
                    sec['label'] = 'chorus'
                else:
                    sec['label'] = 'verse'

        for sec in sections:
            sec['confidence'] = 0.7 if sec['label'] != 'unknown' else 0.3

    except Exception as e:
        print(f"ERROR in compute_structural sections: {e}", file=sys.stderr)
        duration = len(y) / sr
        num_sections = 5
        for i in range(num_sections):
            start = i * (duration / num_sections)
            end = (i+1) * (duration / num_sections)
            label = 'verse'
            if i == 0:
                label = 'intro'
            elif i == num_sections - 1:
                label = 'outro'
            elif i in [1, 3]:
                label = 'chorus'
            sections.append({
                'start': round(start, 2),
                'end': round(end, 2),
                'label': label,
                'confidence': 0.5
            })

    # Assign labels to phrases
    for phrase in phrases:
        overlap_labels = []
        for sec in sections:
            if sec['start'] < phrase['end'] and sec['end'] > phrase['start']:
                overlap_labels.append(sec['label'])
        if overlap_labels:
            from collections import Counter
            counter = Counter(overlap_labels)
            phrase['label'] = counter.most_common(1)[0][0]
        else:
            phrase['label'] = 'unknown'

    return bars, phrases, sections

# ----------------------------------------------------------------------
# Beat grid: per-beat features (optimized)
# ----------------------------------------------------------------------
def compute_beat_grid(analyzer, beat_times, downbeats, phrases):
    """
    Returns list of dicts per beat with keys:
      t, b, p, l, e, td, sf, sc, vp, inst
    """
    y, sr = analyzer.y, analyzer.sr
    duration = analyzer.duration
    
    # Use cached features
    rms = analyzer.rms
    onset_env = analyzer.onset_env
    flux = np.diff(onset_env, prepend=0.0)
    centroid = analyzer.spectral_centroid
    vocal_ratio = analyzer.vocal_ratio
    times_frames = analyzer.times_frames
    onset_times = analyzer.onset_times
    
    # Pre-compute frame indices for beats
    beat_frames = librosa.time_to_frames(beat_times, sr=sr, hop_length=HOP_LENGTH)
    
    beat_grid = []
    for i, beat_t in enumerate(beat_times):
        # Get next beat time
        next_beat = beat_times[i+1] if i+1 < len(beat_times) else beat_t + 1.0
        
        # Find frame indices for this beat interval
        mask = (times_frames >= beat_t) & (times_frames < next_beat)
        
        # Get features using cached data
        if np.any(mask):
            rms_vals = rms[mask]
            flux_vals = flux[mask]
            centroid_vals = centroid[mask]
            vocal_vals = vocal_ratio[mask]
            
            e_val = float(np.mean(rms_vals)) if len(rms_vals) > 0 else 0.0
            l_val = 20 * np.log10(max(e_val, 1e-10))
            sf_val = float(np.mean(flux_vals)) if len(flux_vals) > 0 else 0.0
            sc_val = float(np.mean(centroid_vals)) if len(centroid_vals) > 0 else 0.0
            vp_val = float(np.mean(vocal_vals)) if len(vocal_vals) > 0 else 0.0
        else:
            e_val = 0.0
            l_val = -60.0
            sf_val = 0.0
            sc_val = 0.0
            vp_val = 0.0
        
        # Transient density
        onsets_in_interval = [t for t in onset_times if beat_t <= t < next_beat]
        td_val = len(onsets_in_interval) / (next_beat - beat_t + 1e-6)
        
        vp_val = min(1.0, max(0.0, vp_val))
        inst = vp_val < 0.4

        # Bar and phrase indices
        bar_idx = np.searchsorted(downbeats, beat_t, side='right') - 1
        bar_idx = max(0, bar_idx)
        
        phrase_idx = 0
        for j, phrase in enumerate(phrases):
            if phrase['start'] <= beat_t < phrase['end']:
                phrase_idx = j
                break

        beat_grid.append({
            't': round(beat_t, 3),
            'b': i,
            'p': phrase_idx,
            'l': round(l_val, 1),
            'e': round(e_val, 4),
            'td': round(td_val, 4),
            'sf': round(sf_val, 4),
            'sc': round(sc_val, 1),
            'vp': round(vp_val, 3),
            'inst': inst
        })

    return beat_grid

# ----------------------------------------------------------------------
# Transition profile, Mix anchors, Spectral over time (unchanged but use analyzer)
# ----------------------------------------------------------------------
def compute_transition_profile(beat_grid, beat_times, sections):
    """Same as original but using optimized beat_grid."""
    intro_section = None
    outro_section = None
    for sec in sections:
        if sec.get('label') == 'intro':
            intro_section = sec
        elif sec.get('label') == 'outro':
            outro_section = sec

    intro_beats = [b for b in beat_grid if b['t'] < (beat_times[16] if len(beat_times) > 16 else beat_times[-1] if beat_times else 0)]
    outro_beats = [b for b in beat_grid if b['t'] > (beat_times[-16] if len(beat_times) > 16 else beat_times[0] if beat_times else 0)]

    def compute_intro(intro_beats):
        if not intro_beats:
            return {'riseRate': 0.0, 'averageVocalDensity': 0.0, 'recommendedCueStart': 0.0, 'energyTrajectory': 'constant'}
        energies = [b['e'] for b in intro_beats]
        times = [b['t'] for b in intro_beats]
        if len(times) > 1:
            slope, _ = np.polyfit(times, energies, 1)
        else:
            slope = 0.0
        vocal_density = np.mean([b['vp'] for b in intro_beats])
        cue_start = intro_beats[4]['t'] if len(intro_beats) > 4 else (intro_beats[-1]['t'] if intro_beats else 0.0)
        if slope > 0.01:
            trajectory = 'gradual_build'
        elif slope < -0.01:
            trajectory = 'gradual_fall'
        else:
            trajectory = 'constant'
        return {
            'riseRate': round(slope, 3),
            'averageVocalDensity': round(vocal_density, 3),
            'recommendedCueStart': round(cue_start, 2),
            'energyTrajectory': trajectory
        }

    def compute_outro(outro_beats):
        if not outro_beats:
            return {'decayRate': 0.0, 'averageVocalDensity': 0.0, 'recommendedLoopOut': 0.0, 'energyTrajectory': 'constant'}
        energies = [b['e'] for b in outro_beats]
        times = [b['t'] for b in outro_beats]
        if len(times) > 1:
            slope, _ = np.polyfit(times, energies, 1)
        else:
            slope = 0.0
        vocal_density = np.mean([b['vp'] for b in outro_beats])
        loop_out = outro_beats[-8]['t'] if len(outro_beats) > 8 else (outro_beats[0]['t'] if outro_beats else 0.0)
        if slope < -0.01:
            trajectory = 'sharp_fall'
        elif slope > 0.01:
            trajectory = 'gradual_build'
        else:
            trajectory = 'constant'
        return {
            'decayRate': round(slope, 3),
            'averageVocalDensity': round(vocal_density, 3),
            'recommendedLoopOut': round(loop_out, 2),
            'energyTrajectory': trajectory
        }

    intro_profile = compute_intro(intro_beats)
    outro_profile = compute_outro(outro_beats)

    recommendations = {
        'idealMixDurationSeconds': 16.0,
        'minMixDuration': 4.0,
        'maxMixDuration': 32.0,
        'suggestedEQCurve': 'low_pass_exit' if outro_profile.get('averageVocalDensity', 0) > 0.3 else 'flat',
        'phaseAlignment': 'in_phase'
    }

    return {
        'intro': intro_profile,
        'outro': outro_profile,
        'recommendations': recommendations
    }

def compute_mix_anchors(beat_grid, beat_times, duration):
    """Same as original."""
    anchors = []
    try:
        middle_start = duration * 0.2
        middle_end = duration * 0.8
        middle_beats = [b for b in beat_grid if middle_start <= b['t'] <= middle_end]
        if middle_beats:
            best = max(middle_beats, key=lambda x: x['sf'])
            anchors.append({
                'id': 'early_lift',
                'timestamp': best['t'],
                'barIndex': best['b'] // BEATS_PER_BAR,
                'phraseIndex': best['p'],
                'confidence': round(min(1.0, best['sf'] / 0.5), 2),
                'energyLevel': best['e'],
                'description': 'High spectral flux, likely buildup'
            })

        last_start = duration * 0.6
        last_beats = [b for b in beat_grid if b['t'] >= last_start]
        if last_beats:
            best = min(last_beats, key=lambda x: x['vp'])
            anchors.append({
                'id': 'sweet_spot',
                'timestamp': best['t'],
                'barIndex': best['b'] // BEATS_PER_BAR,
                'phraseIndex': best['p'],
                'confidence': round(1.0 - best['vp'], 2),
                'energyLevel': best['e'],
                'description': 'Low vocal density, breakdown or instrumental'
            })

        last_20_start = duration * 0.8
        last_20_beats = [b for b in beat_grid if b['t'] >= last_20_start]
        if last_20_beats:
            best = min(last_20_beats, key=lambda x: x['e'])
            anchors.append({
                'id': 'late_exit',
                'timestamp': best['t'],
                'barIndex': best['b'] // BEATS_PER_BAR,
                'phraseIndex': best['p'],
                'confidence': round(1.0 - best['e'], 2),
                'energyLevel': best['e'],
                'description': 'Low energy, reverb tail'
            })
    except Exception as e:
        print(f"ERROR in compute_mix_anchors: {e}", file=sys.stderr)

    return anchors

def compute_spectral_over_time(analyzer, bars):
    """Optimized version using cached STFT."""
    try:
        sr = analyzer.sr
        D_mag = analyzer.stft_magnitude
        freqs = librosa.fft_frequencies(sr=sr)
        times = librosa.frames_to_time(np.arange(D_mag.shape[1]), sr=sr, hop_length=HOP_LENGTH)

        buckets = []
        for bar_time in bars:
            bar_idx = bars.index(bar_time)
            next_bar = bars[bar_idx+1] if bar_idx < len(bars)-1 else analyzer.duration
            mask = (times >= bar_time) & (times < next_bar)
            if not np.any(mask):
                continue
            D_seg = D_mag[:, mask]
            band_energies = {}
            for band_name, (f_low, f_high) in BANDS.items():
                idx_low = np.argmax(freqs >= f_low)
                idx_high = np.argmax(freqs >= f_high)
                if idx_high == 0:
                    idx_high = len(freqs)
                energy = np.sum(D_seg[idx_low:idx_high, :]) / (idx_high - idx_low + 1)
                band_energies[band_name] = float(energy)
            buckets.append({
                'timestamp': round(bar_time, 2),
                'sub': band_energies.get('sub', 0.0),
                'low': band_energies.get('low', 0.0),
                'mid': band_energies.get('mid', 0.0),
                'high': band_energies.get('high', 0.0)
            })

        if buckets:
            return {
                'lowEndAvg': round(np.mean([b['sub'] for b in buckets]), 3),
                'midEndAvg': round(np.mean([b['mid'] for b in buckets]), 3),
                'highEndAvg': round(np.mean([b['high'] for b in buckets]), 3),
                'frequencyBuckets': buckets
            }
        else:
            return {'lowEndAvg': 0.0, 'midEndAvg': 0.0, 'highEndAvg': 0.0, 'frequencyBuckets': []}
    except Exception as e:
        print(f"ERROR in compute_spectral_over_time: {e}", file=sys.stderr)
        return {'lowEndAvg': 0.0, 'midEndAvg': 0.0, 'highEndAvg': 0.0, 'frequencyBuckets': []}

# ----------------------------------------------------------------------
# Main analysis function
# ----------------------------------------------------------------------
def analyze_audio(file_path):
    """Main entry point; returns dict with full schema."""
    try:
        # Load audio at lower sample rate for speed
        y, sr, duration = load_audio(file_path, target_sr=22050)
        
        # Create analyzer with caching
        analyzer = AudioAnalyzer(y, sr)

        # Tempo & beats
        bpm, bpm_conf, beat_times, downbeats = compute_tempo_and_beats(y, sr)

        # Key (uses cached chroma)
        key_name, camelot, key_conf = estimate_key(analyzer)

        # Loudness
        loudness = compute_loudness(y, sr)

        # Trim
        trim = compute_trim(y, sr, beat_times)

        # Structural (uses cached MFCC and RMS)
        bars, phrases, sections = compute_structural(analyzer, beat_times, downbeats)

        # Beat grid (uses multiple cached features)
        beat_grid = compute_beat_grid(analyzer, beat_times, downbeats, phrases)

        # Transition profile
        transition_profile = compute_transition_profile(beat_grid, beat_times, sections)

        # Mix anchors
        mix_anchors = compute_mix_anchors(beat_grid, beat_times, duration)

        # Spectral over time (uses cached STFT)
        spectral_over_time = compute_spectral_over_time(analyzer, bars)

        # Build final JSON
        result = {
            "schemaVersion": "1.1.0",
            "trackId": f"isrc_{Path(file_path).stem}",
            "metadata": {
                "durationSeconds": round(duration, 2),
                "sampleRate": int(sr),
                "bpm": round(bpm, 1),
                "bpmConfidence": round(bpm_conf, 2),
                "key": key_name,
                "camelotCode": camelot,
                "keyConfidence": round(key_conf, 2),
                "crestFactorDb": loudness['crestFactorDb'],
                "dynamicRangeLufs": loudness['dynamicRangeLufs'],
                "averageLoudnessLufs": loudness['lufs'],
                "genreTags": []
            },
            "trim": trim,
            "structural": {
                "bars": [round(b, 2) for b in bars],
                "phrases": phrases,
                "sections": sections
            },
            "beatGrid": beat_grid,
            "transitionProfile": transition_profile,
            "mixAnchors": mix_anchors,
            "spectralOverTime": spectral_over_time
        }

        return to_serializable(result)

    except Exception as e:
        print(f"FATAL error in analyze_audio: {e}", file=sys.stderr)
        traceback.print_exc(file=sys.stderr)
        return {"error": str(e)}

# ----------------------------------------------------------------------
# CLI entry point
# ----------------------------------------------------------------------
if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No file path provided"}))
        sys.exit(1)

    file_path = sys.argv[1]
    if not Path(file_path).exists():
        print(json.dumps({"error": f"File not found: {file_path}"}))
        sys.exit(1)

    result = analyze_audio(file_path)
    json_output = json.dumps(result)
    print(json_output)

    if isinstance(result, dict) and "error" in result:
        sys.exit(1)
    else:
        sys.exit(0)