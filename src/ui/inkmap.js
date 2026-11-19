// Renders the surveyed world as a hand-inked paper map (north = -z is up, east = +x is right).
export const INK = '#24151d', PAPER = '#f2e4c8';

function hexRGB(h) { return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }

export function renderPaperMap(sv, scale = 2) {
  const { N, top, ground } = sv;
  const W = N * scale;
  const c = document.createElement('canvas'); c.width = c.height = W;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, W), d = img.data;
  const paper = hexRGB(0xf2e4c8), sand = hexRGB(0xe8cfa6), dune = hexRGB(0xdcb98d), stone = hexRGB(0xcfb08e),
    tall = hexRGB(0xb98476), mesa = hexRGB(0xcf7f6a), ink = hexRGB(0x24151d), edge = hexRGB(0xc9a27c);
  const solid = (i, j) => (i < 0 || j < 0 || i >= N || j >= N) ? 0 : top[j * N + i] > 0 ? 1 : 0;
  const band = (i, j) => (i < 0 || j < 0 || i >= N || j >= N) ? 0 : Math.floor(ground[j * N + i] / 2.2);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = Math.floor(x / scale), j = Math.floor(y / scale), k = j * N + i;
      const g = ground[k], t = top[k];
      let col;
      if (t > 0) {
        col = t > 14 ? mesa : t > 2.6 ? tall : stone;
        // hatching on tall masses
        if (t > 2.6 && ((x + y) % (t > 14 ? 5 : 7) === 0)) col = mix(col, ink, 0.55);
        const outline = !solid(i - 1, j) || !solid(i + 1, j) || !solid(i, j - 1) || !solid(i, j + 1);
        if (outline && (x % scale === 0 || y % scale === 0 || scale === 1)) col = ink;
        else if (outline) col = mix(col, ink, 0.7);
      } else {
        const k2 = Math.min(1, Math.max(0, (g + 1) / 7));
        col = mix(sand, dune, k2);
        if (g > 10) col = mix(col, edge, Math.min(1, (g - 10) / 10));
        // contour lines every 2.2 m of terrain height, broken like pen strokes
        const b = band(i, j);
        if ((b !== band(i + 1, j) || b !== band(i, j + 1)) && rnd() < 0.75) col = mix(col, ink, g > 10 ? 0.35 : 0.22);
        if (rnd() < 0.025) col = mix(col, ink, 0.25); // stipple
      }
      const p = (y * W + x) * 4;
      const grain = (rnd() - 0.5) * 10;
      d[p] = col[0] + grain; d[p + 1] = col[1] + grain; d[p + 2] = col[2] + grain; d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
