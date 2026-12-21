'use strict';

const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, 'test-sounds');
const SAMPLE_RATE = 44100;

function writeWav(fileName, samples) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = SAMPLE_RATE * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  const outPath = path.join(OUT_DIR, fileName);
  fs.writeFileSync(outPath, buffer);
  console.log('Wrote', outPath, `(${(samples.length / SAMPLE_RATE).toFixed(1)}s, ${buffer.length} bytes)`);
}

function makeSine(durationSec, freq, amp) {
  const len = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    // Tiny edge envelope to avoid clicks at exact boundaries
    let env = 1;
    if (i < 441) env = i / 441;
    else if (i > len - 441) env = (len - i) / 441;
    out[i] = Math.sin(2 * Math.PI * freq * t) * amp * env;
  }
  return out;
}

function makeFilteredNoise(durationSec, amp) {
  const len = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Float32Array(len);
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    prev = prev * 0.94 + white * 0.06;
    let env = 1;
    if (i < 2205) env = i / 2205;
    else if (i > len - 2205) env = (len - i) / 2205;
    out[i] = prev * amp * env * 3.5;
  }
  return out;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
writeWav('music1.wav', makeSine(20, 220, 0.25));
writeWav('music2.wav', makeSine(20, 330, 0.25));
writeWav('sfx-beep.wav', makeSine(0.4, 880, 0.35));
writeWav('ambience-noise.wav', makeFilteredNoise(5, 0.2));
