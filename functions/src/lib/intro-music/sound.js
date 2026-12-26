/**
 * sound.js — raw music turned into an intro: brought to the sample rate every
 * episode has, levelled, faded at both ends and encoded with the same MP3
 * settings, so it can stand in front of an episode as if it were one file.
 * Pure arithmetic on samples.
 */
import { downmixToMono } from '../listen-and-learn/speech/gemini-audio.js';
import { MP3_BITRATE_KBPS, encodePcmToMp3 } from '../listen-and-learn/speech/mp3.js';

/** ELEVENLABS_OUTPUT_FORMAT's rate (mp3_44100_64). */
const EPISODE_RATE = 44_100;
const FADE_IN_SECONDS = 0.05;
/** The last part fades out: a third of a short intro, two seconds at most. */
const fadeOutSeconds = (seconds) => Math.min(2, seconds / 3);
/** A breath between the music and the first word. */
const SILENCE_SECONDS = 0.4;
/** The loudest moment, under speech's own peaks; a quiet track is raised at most fourfold. */
const PEAK = 0.6;
const MAX_GAIN = 4;
/** Half the width of the resampling filter, in input samples. */
const TAPS = 16;

/** Whether the answer is one channel or two, worked out from its length: the API does not say. */
export function channelsOf(bytes, sampleRate, seconds) {
  const channels = Math.round(bytes / (2 * sampleRate * seconds));
  return channels === 1 || channels === 2 ? channels : null;
}

/** Windowed-sinc resampling of mono samples; the cutoff follows the lower rate, so nothing folds back as noise. */
export function resample(samples, from, to) {
  if (from === to) return Float32Array.from(samples);
  const out = new Float32Array(Math.floor((samples.length * to) / from));
  const cutoff = Math.min(1, to / from);
  for (let i = 0; i < out.length; i += 1) {
    const centre = (i * from) / to;
    const first = Math.max(0, Math.ceil(centre - TAPS));
    const last = Math.min(samples.length - 1, Math.floor(centre + TAPS));
    let sum = 0;
    let weight = 0;
    for (let n = first; n <= last; n += 1) {
      const x = n - centre;
      const angle = Math.PI * x * cutoff;
      const w = (x === 0 ? 1 : Math.sin(angle) / angle) * (0.5 + 0.5 * Math.cos((Math.PI * x) / TAPS));
      sum += samples[n] * w;
      weight += w;
    }
    out[i] = weight === 0 ? 0 : sum / weight;
  }
  return out;
}

/** Level and fade, in place. */
function shape(samples) {
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  const gain = peak > 0 ? Math.min(MAX_GAIN, (PEAK * 32767) / peak) : 0;
  const rise = Math.round(FADE_IN_SECONDS * EPISODE_RATE);
  const fall = Math.round(fadeOutSeconds(samples.length / EPISODE_RATE) * EPISODE_RATE);
  for (let i = 0; i < samples.length; i += 1) {
    const toEnd = samples.length - 1 - i;
    // The squared fall sounds even; a straight one seems to stop suddenly.
    samples[i] *= gain * Math.min(1, i / rise) * Math.min(1, toEnd / fall) ** 2;
  }
  return samples;
}

/**
 * @param {Buffer} pcm signed 16-bit little-endian
 * @param {{ sampleRate: number, seconds: number }} asked for
 * @returns {{ audio: Buffer, durationSeconds: number }|null} null when the bytes are not that sound
 */
export function introFromPcm(pcm, { sampleRate, seconds }) {
  const channels = channelsOf(pcm.length, sampleRate, seconds);
  if (!channels) return null;
  const mono = downmixToMono(pcm.subarray(0, pcm.length - (pcm.length % (channels * 2))), channels);
  const samples = Float32Array.from({ length: mono.length / 2 }, (_, i) => mono.readInt16LE(i * 2));
  if (samples.every((value) => value === 0)) return null;
  const shaped = shape(resample(samples, sampleRate, EPISODE_RATE));
  const whole = Buffer.alloc((shaped.length + Math.round(SILENCE_SECONDS * EPISODE_RATE)) * 2);
  shaped.forEach((value, i) => whole.writeInt16LE(Math.round(value), i * 2));
  const audio = encodePcmToMp3(whole, { sampleRate: EPISODE_RATE });
  return { audio, durationSeconds: Math.round((audio.length * 8) / (MP3_BITRATE_KBPS * 1000)) };
}
