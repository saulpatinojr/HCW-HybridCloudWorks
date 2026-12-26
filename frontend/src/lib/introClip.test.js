import { afterEach, describe, expect, it, vi } from 'vitest';
import * as server from '../../../functions/src/lib/intro-music/model.js';
import { readAudioDuration } from './interviewAudioFile';
import {
  CLIP_RATE,
  MAX_MUSIC_BYTES,
  cutPart,
  musicFileProblem,
  openMusic,
  partProblem,
  toSamples,
  wavOf,
} from './introClip';

const limits = { minSeconds: 3, maxSeconds: 10 };
afterEach(() => vi.unstubAllGlobals());

describe('the part of a music file', () => {
  it('is exactly what the server takes', async () => {
    expect(CLIP_RATE).toBe(server.UPLOAD_SAMPLE_RATE);
    const start = vi.fn();
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        constructor(_channels, frames) {
          this.frames = frames;
        }
        createBufferSource() {
          return { connect() {}, start };
        }
        async startRendering() {
          return { getChannelData: () => new Float32Array(this.frames) };
        }
      }
    );
    const samples = await cutPart({}, { start: 12.5, seconds: 7 });
    expect(start).toHaveBeenCalledWith(0, 12.5, 7);
    expect(server.uploadSeconds(samples.length)).toBe(7);
  });

  it('writes samples low byte first and never past the limit', () => {
    expect([...toSamples(Float32Array.from([0, 1, -1, 2]))]).toEqual([
      0, 0, 0xff, 0x7f, 0x01, 0x80, 0xff, 0x7f,
    ]);
  });

  it('is a WAV file with its true length', async () => {
    const wav = wavOf(new Uint8Array(100));
    expect(wav.size).toBe(144);
    expect(wav.type).toBe('audio/wav');
  });

  it('must be whole seconds inside the file', () => {
    const problem = (part) => partProblem({ start: 0, seconds: 5, duration: 60, limits, ...part });
    expect(problem()).toBe('');
    expect(problem({ start: 55 })).toBe('');
    expect(problem({ start: 55.1 })).toMatch(/file ends/);
    expect(problem({ duration: 4 })).toMatch(/shorter length/);
    expect(problem({ start: -1 })).toMatch(/0 or later/);
    expect(problem({ start: NaN })).toMatch(/0 or later/);
    for (const seconds of [2, 11, 4.5, NaN]) expect(problem({ seconds })).toMatch(/3 to 10/);
  });
});

vi.mock('./interviewAudioFile', () => ({ readAudioDuration: vi.fn(async () => 60) }));

describe('opening a file', () => {
  it('refuses an empty or a very large one before reading it', async () => {
    expect(musicFileProblem({ size: 0 })).toMatch(/empty/);
    expect(musicFileProblem({ size: MAX_MUSIC_BYTES + 1 })).toMatch(/50 MB/);
    expect(musicFileProblem({ size: 5 })).toBe('');
  });

  it('says so when the browser cannot open it, or it is too long', async () => {
    const file = { size: 5, arrayBuffer: async () => new ArrayBuffer(5) };
    const answer = (decode) =>
      vi.stubGlobal(
        'OfflineAudioContext',
        class {
          decodeAudioData = decode;
        }
      );
    answer(async () => {
      throw new Error('raw words');
    });
    await expect(openMusic(file, limits)).rejects.toThrow(/could not be opened as music/);
    answer(async () => ({ duration: 3600 }));
    await expect(openMusic(file, limits)).rejects.toThrow(/15 minutes/);
    answer(async () => ({ duration: 2 }));
    await expect(openMusic(file, limits)).rejects.toThrow(/3 seconds or more/);
  });

  it('does not open a file that says it is too long, and opens one that does not say', async () => {
    const file = { size: 5, arrayBuffer: vi.fn(async () => new ArrayBuffer(5)) };
    readAudioDuration.mockResolvedValueOnce(3600);
    await expect(openMusic(file, limits)).rejects.toThrow(/15 minutes/);
    expect(file.arrayBuffer).not.toHaveBeenCalled();
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = async () => ({ duration: 30 });
      }
    );
    readAudioDuration.mockRejectedValueOnce(new Error('unreadable'));
    expect(await openMusic(file, limits)).toEqual({ duration: 30 });
  });
});
