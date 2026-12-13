/** The H.264 codec string (High profile) at the lowest level that fits the frame and rate. */
export function avcCodec(width: number, height: number, fps: number): string {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const rate = mbs * fps;
  // Levels 4.0, 4.2, 5.1.
  const level = mbs <= 8192 && rate <= 245760 ? "28" : mbs <= 8704 && rate <= 522240 ? "2a" : "33";
  return `avc1.6400${level}`;
}
