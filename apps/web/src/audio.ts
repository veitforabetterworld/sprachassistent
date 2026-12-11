/** Recording in the browser down to what the recognizer reads (16 kHz mono WAV). */

function encodeWav(samples: Int16Array, rate: number): Blob {
  const data = samples.length * 2;
  const buffer = new ArrayBuffer(44 + data);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + data, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, data, true);
  let offset = 44;
  for (const sample of samples) {
    view.setInt16(offset, sample, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" }); // i18n-ignore: mime type
}

/** MediaRecorder output down to the 16 kHz mono WAV the recognizer reads. */
export async function toWav16k(blob: Blob): Promise<Blob> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const length = decoded.length;
    const mono = new Float32Array(length);
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      const data = decoded.getChannelData(channel);
      for (let i = 0; i < length; i++) mono[i] += data[i] / decoded.numberOfChannels;
    }
    const rate = 16000;
    const outLength = Math.max(1, Math.floor((mono.length * rate) / decoded.sampleRate));
    const pcm = new Int16Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const src = (i * decoded.sampleRate) / rate;
      const index = Math.floor(src);
      const frac = src - index;
      const a = mono[index] ?? 0;
      const b = mono[index + 1] ?? a;
      const sample = Math.max(-1, Math.min(1, a + (b - a) * frac));
      pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }
    return encodeWav(pcm, rate);
  } finally {
    await context.close();
  }
}
