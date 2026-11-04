// 체감 음량(ITU-R BS.1770 K 가중). 효과음은 0.4초 창의 최대 순간 음량(mom), 음악과 반복 소리는 평균(avg)으로 쓴다

export interface PcmLike {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(ch: number): Float32Array;
}

export function loudness(buf: PcmLike): { mom: number; avg: number } {
  const fs = buf.sampleRate;
  let K = Math.tan((Math.PI * 1681.974450955533) / fs);
  const Q1 = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20);
  const Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q1 + K * K;
  const b0 = (Vh + (Vb * K) / Q1 + K * K) / a0;
  const b1 = (2 * (K * K - Vh)) / a0;
  const b2 = (Vh - (Vb * K) / Q1 + K * K) / a0;
  const a1 = (2 * (K * K - 1)) / a0;
  const a2 = (1 - K / Q1 + K * K) / a0;
  K = Math.tan((Math.PI * 38.13547087602444) / fs);
  const Q2 = 0.5003270373238773;
  a0 = 1 + K / Q2 + K * K;
  const c1 = (2 * (K * K - 1)) / a0;
  const c2 = (1 - K / Q2 + K * K) / a0;
  const n = buf.length;
  const hop = Math.max(1, Math.round(fs * 0.1));
  const blk = new Float64Array(Math.max(1, Math.ceil(n / hop)));
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const x = buf.getChannelData(ch);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let i = 0; i < n; i++) {
      const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      const z = y - 2 * y1 + y2 - c1 * z1 - c2 * z2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = y; z2 = z1; z1 = z;
      blk[Math.floor(i / hop)] += z * z;
    }
  }
  const L = (m: number) => -0.691 + 10 * Math.log10(m + 1e-15);
  if (blk.length < 4) {
    const all = L(blk.reduce((a, b) => a + b, 0) / Math.max(1, n));
    return { mom: round1(all), avg: round1(all) };
  }
  let mx = 0, sum = 0, cnt = 0;
  for (let j = 0; j + 4 <= blk.length; j++) {
    const m = (blk[j] + blk[j + 1] + blk[j + 2] + blk[j + 3]) / (4 * hop);
    if (m > mx) mx = m;
    if (m > 1.2e-7) { sum += m; cnt++; } // −70 LUFS 아래 무음은 평균에서 뺀다
  }
  return { mom: round1(L(mx)), avg: round1(cnt ? L(sum / cnt) : -99) };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

// 이 파일을 목표 음량에 맞추려고 더하거나 빼는 dB. 조용한 파일은 12 dB까지만 올린다
export function trim(target: number | null, meta: { mom: number; avg: number } | undefined, loop: boolean): number {
  if (target === null || !meta) return 0;
  const m = loop ? meta.avg : meta.mom;
  if (!Number.isFinite(m) || m < -90) return 0;
  return Math.max(-40, Math.min(12, target - m));
}
