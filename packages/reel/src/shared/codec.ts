/** The H.264 codec string (High profile) at the lowest level that fits the frame and rate. */
export function avcCodec(width: number, height: number, fps: number): string {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const rate = mbs * fps;
  // Levels 4.0, 4.2, 5.1.
  const level = mbs <= 8192 && rate <= 245760 ? "28" : mbs <= 8704 && rate <= 522240 ? "2a" : "33";
  return `avc1.6400${level}`;
}

/**
 * The VP9 codec string (profile 0, 8-bit 4:2:0) at the lowest level that fits the picture and its
 * samples per second: 3.1 up to 1280×720 at 30, 4.1 up to 2048 wide at 60, 5.1 beyond.
 */
export function vp9Codec(width: number, height: number, fps: number): string {
  const samples = width * height;
  const rate = samples * fps;
  const level = samples <= 983040 && rate <= 36864000 ? "31" : samples <= 2228224 && rate <= 133693440 ? "41" : "51";
  return `vp09.00.${level}.08`;
}
