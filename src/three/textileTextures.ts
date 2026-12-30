import * as THREE from 'three';

function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function periodicNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % freq) + freq) % freq;
  const y0 = ((iy % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export interface SkinTexturePack {
  dermis: THREE.DataTexture;
  grain: THREE.DataTexture;
  dispose: () => void;
}

/**
 * Generates seamless photorealistic skin micro-surface textures:
 * - dermis (512x512): R = multi-scale capillary perfusion warmth, G = natural melanin/undertone mottling,
 *   B = 9,500 fine multi-scale pores & subtle vellus follicle pits
 * - grain  (512x512): R = micro-crease & pore valley height, G/B = slope normal X/Y for close-up GGX skin specular
 */
export function createSkinTextures(renderer: THREE.WebGLRenderer): SkinTexturePack {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // 1. Packed dermis texture (512x512)
  const dSize = 512;
  const dBuf = new Uint8Array(dSize * dSize * 4);
  const follicles = new Float32Array(dSize * dSize);

  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Scatter ~9,500 multi-scale fine pores & delicate vellus follicles
  for (let i = 0; i < 9500; i++) {
    const cx = rand() * dSize;
    const cy = rand() * dSize;
    const isFinePore = i >= 3600;
    const rad = isFinePore ? 0.55 + rand() * 0.58 : 0.85 + rand() * 0.92;
    const amp = isFinePore ? 0.24 + rand() * 0.36 : 0.38 + rand() * 0.54;
    const minX = Math.floor(cx - rad - 1);
    const maxX = Math.ceil(cx + rad + 1);
    const minY = Math.floor(cy - rad - 1);
    const maxY = Math.ceil(cy + rad + 1);
    for (let y = minY; y <= maxY; y++) {
      const wy = ((y % dSize) + dSize) % dSize;
      for (let x = minX; x <= maxX; x++) {
        const wx = ((x % dSize) + dSize) % dSize;
        const dist = Math.hypot(x - cx, y - cy) / rad;
        if (dist < 1) {
          const val = Math.pow(1 - dist * dist, 1.85) * amp;
          const idx = wy * dSize + wx;
          if (val > follicles[idx]) follicles[idx] = val;
        }
      }
    }
  }

  for (let y = 0; y < dSize; y++) {
    const v = y / dSize;
    for (let x = 0; x < dSize; x++) {
      const u = x / dSize;
      // Blood perfusion (multi-octave capillary warmth + micro-flush variation)
      const perfusion =
        0.44 * periodicNoise(u, v, 5, 11) +
        0.30 * periodicNoise(u, v, 11, 23) +
        0.16 * periodicNoise(u, v, 23, 37) +
        0.10 * periodicNoise(u, v, 47, 41);
      // Melanin / natural warm-cool undertone mottling + micro-speckle
      const pigment =
        0.42 * periodicNoise(u, v, 7, 53) +
        0.28 * periodicNoise(u, v, 17, 71) +
        0.18 * periodicNoise(u, v, 31, 89) +
        0.12 * periodicNoise(u, v, 64, 97);
      const pit = follicles[y * dSize + x];
      const o = (y * dSize + x) * 4;
      dBuf[o] = Math.round(THREE.MathUtils.clamp(perfusion, 0, 1) * 255);
      dBuf[o + 1] = Math.round(THREE.MathUtils.clamp(pigment, 0, 1) * 255);
      dBuf[o + 2] = Math.round(THREE.MathUtils.clamp(pit, 0, 1) * 255);
      dBuf[o + 3] = 255;
    }
  }

  const dermis = new THREE.DataTexture(dBuf, dSize, dSize, THREE.RGBAFormat);
  dermis.wrapS = THREE.RepeatWrapping;
  dermis.wrapT = THREE.RepeatWrapping;
  dermis.generateMipmaps = true;
  dermis.minFilter = THREE.LinearMipmapLinearFilter;
  dermis.magFilter = THREE.LinearFilter;
  dermis.anisotropy = maxAniso;
  dermis.needsUpdate = true;

  // 2. High-detail micro-skin diamond crease + pore dimple height & slope normal map (512x512)
  const gSize = 512;
  const hField = new Float32Array(gSize * gSize);
  for (let y = 0; y < gSize; y++) {
    const v = y / gSize;
    for (let x = 0; x < gSize; x++) {
      const u = x / gSize;
      const warpA = 0.038 * (periodicNoise(u, v, 8, 101) - 0.5);
      const warpB = 0.038 * (periodicNoise(u, v, 8, 131) - 0.5);
      const d1 = Math.abs(Math.sin((u * 18 + v * 15 + warpA * 10) * Math.PI));
      const d2 = Math.abs(Math.sin((u * 17 - v * 19 + warpB * 10) * Math.PI));
      const d3 = Math.abs(Math.sin((u * 35 + v * 29 + warpA * 15) * Math.PI));
      // Diamond skin micro-plates separated by fine epidermal creases
      const crease =
        Math.pow(d1, 0.36) * 0.44 +
        Math.pow(d2, 0.36) * 0.41 +
        Math.pow(d3, 0.46) * 0.15;
      const fine = 0.09 * periodicNoise(u, v, 48, 163);
      // Subtle pore dimple depressions baked directly into normal heightfield
      const poreIndent = follicles[y * dSize + x] * 0.24;
      hField[y * gSize + x] = THREE.MathUtils.clamp(crease * 0.91 + fine - poreIndent, 0, 1);
    }
  }

  const gBuf = new Uint8Array(gSize * gSize * 4);
  for (let y = 0; y < gSize; y++) {
    const ym = (y - 1 + gSize) % gSize;
    const yp = (y + 1) % gSize;
    for (let x = 0; x < gSize; x++) {
      const xm = (x - 1 + gSize) % gSize;
      const xp = (x + 1) % gSize;
      const h = hField[y * gSize + x];
      const dx = (hField[y * gSize + xp] - hField[y * gSize + xm]) * 2.85;
      const dy = (hField[yp * gSize + x] - hField[ym * gSize + x]) * 2.85;
      const o = (y * gSize + x) * 4;
      gBuf[o] = Math.round(h * 255);
      gBuf[o + 1] = Math.round(THREE.MathUtils.clamp(dx * 0.5 + 0.5, 0, 1) * 255);
      gBuf[o + 2] = Math.round(THREE.MathUtils.clamp(dy * 0.5 + 0.5, 0, 1) * 255);
      gBuf[o + 3] = 255;
    }
  }

  const grain = new THREE.DataTexture(gBuf, gSize, gSize, THREE.RGBAFormat);
  grain.wrapS = THREE.RepeatWrapping;
  grain.wrapT = THREE.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.magFilter = THREE.LinearFilter;
  grain.anisotropy = maxAniso;
  grain.needsUpdate = true;

  return {
    dermis,
    grain,
    dispose: () => {
      dermis.dispose();
      grain.dispose();
    },
  };
}

export interface TextileLibrary {
  fishnetWide: THREE.CanvasTexture;
  fishnetFine: THREE.CanvasTexture;
  floralLace: THREE.CanvasTexture;
  polkaDot: THREE.CanvasTexture;
  woolFlannel: THREE.CanvasTexture;
  tartanSlate: THREE.CanvasTexture;
  tartanCrimson: THREE.CanvasTexture;
  ivoryWool: THREE.CanvasTexture;
  briefsLace: THREE.CanvasTexture;
  briefsSatin: THREE.CanvasTexture;
  briefsCotton: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvasTex(
  canvas: HTMLCanvasElement,
  renderer: THREE.WebGLRenderer,
  srgb = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildFishnetCanvas(
  size: number,
  cells: number,
  strandWidth: number
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const step = size / cells;
  // R = coverage, G = yarn highlight/thickness, B = knot intensity
  ctx.lineCap = 'round';
  for (let i = -cells; i <= cells * 2; i++) {
    // Diagonal strands + subtle twin-filament braid
    ctx.strokeStyle = 'rgb(235, 195, 40)';
    ctx.lineWidth = strandWidth;
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i * step, size);
    ctx.lineTo(i * step + size, 0);
    ctx.stroke();
  }

  // Interlaced knots at every diamond crossing
  for (let y = 0; y <= cells * 2; y++) {
    for (let x = 0; x <= cells * 2; x++) {
      const kx = (x * step) / 2;
      const ky = (y * step) / 2;
      if ((x + y) % 2 !== 0) continue;
      ctx.fillStyle = 'rgb(255, 245, 255)';
      ctx.beginPath();
      ctx.arc(kx, ky, strandWidth * 0.78, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return c;
}

/**
 * Botanical floral jacquard lace tile inspired by fine French hosiery lace:
 * R = pattern density/coverage, G = raised embroidery thread relief, B = delicate mesh ground
 */
function buildFloralLaceCanvas(size = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(16, 12, 24)';
  ctx.fillRect(0, 0, size, size);

  // Delicate hexagonal French bobbinet tulle ground
  ctx.strokeStyle = 'rgba(128, 118, 148, 0.58)';
  ctx.lineWidth = 0.9;
  const cols = 32;
  const mStep = size / cols;
  for (let i = -cols; i <= cols * 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * mStep, 0);
    ctx.lineTo(i * mStep + size * 0.58, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i * mStep, size);
    ctx.lineTo(i * mStep + size * 0.58, 0);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(105, 96, 122, 0.35)';
  for (let y = 0; y < size; y += mStep * 0.86) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Helper to draw seamlessly tiled ornate botanical motifs
  const tile = (draw: (ox: number, oy: number) => void) => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        draw(ox, oy);
      }
    }
  };

  // Intricate twin filigree scroll vines with fine stippled cordonnet edges
  for (let lane = 0; lane < 2; lane++) {
    const baseX = (lane + 0.5) * (size / 2);
    tile((ox, oy) => {
      if (oy !== 0) return;
      ctx.strokeStyle = 'rgba(218, 210, 185, 0.82)';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      for (let y = 0; y <= size; y += 4) {
        const t = (y / size) * Math.PI * 2;
        const x = ox + baseX + Math.sin(t + lane * Math.PI) * (size * 0.11);
        if (y === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Delicate inner shadow scroll
      ctx.strokeStyle = 'rgba(175, 168, 155, 0.62)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let y = 0; y <= size; y += 4) {
        const t = (y / size) * Math.PI * 2;
        const x = ox + baseX + Math.sin(t + lane * Math.PI + 0.45) * (size * 0.085);
        if (y === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
  }

  // Delicate layered Chantilly rose & fern frond cluster
  const drawChantillyRose = (cx: number, cy: number, r: number, rot: number) => {
    tile((ox, oy) => {
      const px = cx + ox;
      const py = cy + oy;
      if (px < -r * 2.5 || px > size + r * 2.5 || py < -r * 2.5 || py > size + r * 2.5) return;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);

      // Outer scalloped lacy petals (hollow translucent center + bright cordonnet outline!)
      const petals = 5;
      for (let p = 0; p < petals; p++) {
        const a = (p / petals) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = 'rgba(155, 148, 140, 0.42)';
        ctx.beginPath();
        ctx.ellipse(r * 0.58, 0, r * 0.44, r * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(242, 236, 222, 0.92)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        // Fine radial vein stitch inside each petal
        ctx.strokeStyle = 'rgba(215, 208, 195, 0.72)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(r * 0.2, 0);
        ctx.lineTo(r * 0.85, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Inner nested petals
      for (let p = 0; p < petals; p++) {
        const a = ((p + 0.5) / petals) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = 'rgba(195, 188, 178, 0.56)';
        ctx.beginPath();
        ctx.ellipse(r * 0.30, 0, r * 0.24, r * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 250, 238, 0.95)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }

      // Picot stamen center ring
      ctx.fillStyle = 'rgba(250, 245, 235, 0.95)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.11, 0, Math.PI * 2);
      ctx.fill();

      // Delicate fern leaves fanning out on both sides
      for (const side of [-1, 1]) {
        for (let l = 0; l < 3; l++) {
          ctx.save();
          ctx.rotate(side * (0.6 + l * 0.42));
          ctx.translate(r * (0.95 + l * 0.12), 0);
          ctx.fillStyle = 'rgba(162, 155, 148, 0.48)';
          ctx.beginPath();
          ctx.ellipse(r * 0.26, 0, r * 0.28, r * 0.11, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(232, 226, 212, 0.85)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    });
  };

  drawChantillyRose(size * 0.25, size * 0.22, size * 0.088, 0.25);
  drawChantillyRose(size * 0.75, size * 0.72, size * 0.088, 1.1);
  drawChantillyRose(size * 0.72, size * 0.26, size * 0.064, 0.8);
  drawChantillyRose(size * 0.28, size * 0.76, size * 0.064, 2.0);
  drawChantillyRose(size * 0.50, size * 0.48, size * 0.056, 0.4);
  drawChantillyRose(size * 0.02, size * 0.50, size * 0.052, 1.5);

  // Tiny embroidered picot dot accents scattered along the vine
  ctx.fillStyle = 'rgba(240, 235, 225, 0.85)';
  for (let i = 0; i < 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    const lane = i % 2;
    const x = ((lane + 0.5) * 0.5 + Math.sin(t + lane * Math.PI) * 0.13) * size;
    const y = (i / 64) * size;
    ctx.beginPath();
    ctx.arc((x + size) % size, y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  return c;
}

function buildPolkaDotCanvas(size = 256): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(0, 0, 0)';
  ctx.fillRect(0, 0, size, size);

  const dots: [number, number][] = [
    [0.25, 0.25],
    [0.75, 0.75],
  ];
  for (const [ux, uy] of dots) {
    const cx = ux * size;
    const cy = uy * size;
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, size * 0.092);
    g.addColorStop(0, 'rgb(255, 240, 220)');
    g.addColorStop(0.75, 'rgb(245, 225, 195)');
    g.addColorStop(1, 'rgb(0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.095, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

/**
 * Brushed wool flannel texture with 14,500 short woven wool fibers
 */
function buildBrushedWoolCanvas(
  baseRgb: [number, number, number],
  variation: number
): HTMLCanvasElement {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctx.fillRect(0, 0, size, size);

  // Subtle diagonal twill weave base
  ctx.strokeStyle = `rgba(${Math.min(255, baseRgb[0] + 18)},${Math.min(
    255,
    baseRgb[1] + 18
  )},${Math.min(255, baseRgb[2] + 20)},0.16)`;
  ctx.lineWidth = 1;
  for (let i = -size; i < size * 2; i += 4) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }

  let seed = 424242 + baseRgb[0];
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 14500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 8;
    const ang = (rand() - 0.5) * Math.PI;
    const delta = Math.round((rand() - 0.5) * variation);
    const r = THREE.MathUtils.clamp(baseRgb[0] + delta, 0, 255);
    const g = THREE.MathUtils.clamp(baseRgb[1] + delta, 0, 255);
    const b = THREE.MathUtils.clamp(baseRgb[2] + delta + 1, 0, 255);
    ctx.strokeStyle = `rgba(${r},${g},${b},0.34)`;
    ctx.lineWidth = 0.75 + rand() * 0.65;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  return c;
}

/**
 * Woven twill tartan plaid canvas for pleated skirt presets
 */
function buildTartanCanvas(
  base: string,
  bandWide: string,
  bandMid: string,
  accentLine: string
): HTMLCanvasElement {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const stripes: Array<[number, number, string, number]> = [
    [0, 88, bandWide, 0.72],
    [136, 42, bandMid, 0.62],
    [256, 88, bandWide, 0.72],
    [392, 42, bandMid, 0.62],
    [42, 7, accentLine, 0.88],
    [298, 7, accentLine, 0.88],
    [154, 5, accentLine, 0.65],
    [410, 5, accentLine, 0.65],
  ];

  // Warp (vertical)
  for (const [pos, w, col, alpha] of stripes) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = col;
    ctx.fillRect(pos, 0, w, size);
    ctx.restore();
  }
  // Weft (horizontal)
  for (const [pos, w, col, alpha] of stripes) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.75;
    ctx.fillStyle = col;
    ctx.fillRect(0, pos, size, w);
    ctx.restore();
  }

  // Diagonal 2/2 twill micro-texture
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = -size; i < size * 2; i += 3) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }

  return c;
}

/**
 * Procedural French scalloped Chantilly lace briefs texture (tintable white/cream map):
 * Delicately patterned floral tulle body with scalloped eyelash-lace trim along top & bottom edges.
 */
function buildBriefsLaceCanvas(size = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Soft translucent-look woven tulle base
  ctx.fillStyle = '#ddd7d3';
  ctx.fillRect(0, 0, size, size);

  // Fine hexagonal lace mesh ground
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 1.0;
  const step = size / 32;
  for (let i = -32; i <= 64; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step + size * 0.5, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i * step, size);
    ctx.lineTo(i * step + size * 0.5, 0);
    ctx.stroke();
  }

  // Subtle shaded floral lace medallions across body
  const cols = 8;
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const cx = ((col + (r % 2) * 0.5) / cols) * size;
      const cy = ((r + 0.5) / rows) * size;
      const rad = size * 0.042;
      ctx.save();
      ctx.translate(cx, cy);
      for (let p = 0; p < 5; p++) {
        ctx.save();
        ctx.rotate((p / 5) * Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.beginPath();
        ctx.ellipse(rad * 0.52, 0, rad * 0.44, rad * 0.25, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = 1.15;
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Scalloped picot lace elastic trim along top waistband (y near 0) & leg openings (y near size)
  const scallops = 24;
  const scW = size / scallops;
  for (const edge of ['top', 'bottom'] as const) {
    const baseY = edge === 'top' ? 28 : size - 28;
    const dir = edge === 'top' ? 1 : -1;
    // Soft opaque elastic satin band backing
    ctx.fillStyle = 'rgba(248, 245, 243, 0.72)';
    ctx.fillRect(0, edge === 'top' ? 0 : size - 24, size, 24);
    for (let i = 0; i < scallops; i++) {
      const sx = (i + 0.5) * scW;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(sx, baseY, scW * 0.46, edge === 'top' ? 0 : Math.PI, edge === 'top' ? Math.PI : Math.PI * 2);
      ctx.stroke();
      // Tiny embroidered eyelet dot inside each scallop
      ctx.fillStyle = 'rgba(182, 174, 170, 0.65)';
      ctx.beginPath();
      ctx.arc(sx, baseY + dir * 4, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return c;
}

/**
 * Procedural silk charmeuse satin briefs texture:
 * Lustrous ultra-fine diagonal twill with soft woven sheen & narrow picot elastic border.
 */
function buildBriefsSatinCanvas(size = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#f0ece9');
  grad.addColorStop(0.32, '#ffffff');
  grad.addColorStop(0.65, '#eae5e1');
  grad.addColorStop(1, '#f4f0ed');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Micro silk twill fibers
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 0.8;
  for (let i = -size; i < size * 2; i += 4) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size * 0.7, size);
    ctx.stroke();
  }

  // Sleek stitched satin piping at waistband & leg opening
  for (const yPos of [14, size - 14]) {
    ctx.strokeStyle = 'rgba(210, 204, 200, 0.65)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0, yPos);
    ctx.lineTo(size, yPos);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, yPos + (yPos < 50 ? 4 : -4));
    ctx.lineTo(size, yPos + (yPos < 50 ? 4 : -4));
    ctx.stroke();
  }

  return c;
}

/**
 * Procedural soft combed ribbed cotton briefs texture with stitched elastic hem trim.
 */
function buildBriefsCottonCanvas(size = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e9e5e1';
  ctx.fillRect(0, 0, size, size);

  // Fine vertical 2x2 cotton rib knit
  for (let x = 0; x < size; x += 6) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.fillRect(x, 0, 2.5, size);
    ctx.fillStyle = 'rgba(180, 174, 168, 0.22)';
    ctx.fillRect(x + 3, 0, 2, size);
  }

  // Clean stitched cotton waistband & leg-opening binding
  for (const edge of ['top', 'bottom'] as const) {
    const y0 = edge === 'top' ? 0 : size - 26;
    ctx.fillStyle = 'rgba(242, 238, 234, 0.92)';
    ctx.fillRect(0, y0, size, 26);
    ctx.strokeStyle = 'rgba(175, 168, 162, 0.6)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    const stitchY = edge === 'top' ? 22 : size - 22;
    ctx.beginPath();
    ctx.moveTo(0, stitchY);
    ctx.lineTo(size, stitchY);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  return c;
}

export function createTextileLibrary(renderer: THREE.WebGLRenderer): TextileLibrary {
  const fishnetWide = makeCanvasTex(buildFishnetCanvas(512, 8, 7.2), renderer, false);
  const fishnetFine = makeCanvasTex(buildFishnetCanvas(512, 16, 4.4), renderer, false);
  const floralLace = makeCanvasTex(buildFloralLaceCanvas(512), renderer, false);
  const polkaDot = makeCanvasTex(buildPolkaDotCanvas(256), renderer, false);

  const woolFlannel = makeCanvasTex(buildBrushedWoolCanvas([24, 26, 32], 24), renderer, false);
  const ivoryWool = makeCanvasTex(buildBrushedWoolCanvas([232, 224, 215], 22), renderer, false);
  const tartanSlate = makeCanvasTex(
    buildTartanCanvas('#536475', '#222b36', '#98a6b3', '#d8dee4'),
    renderer,
    false
  );
  const tartanCrimson = makeCanvasTex(
    buildTartanCanvas('#6a1e24', '#1b1a20', '#9b2e36', '#dfcfa8'),
    renderer,
    false
  );

  const briefsLace = makeCanvasTex(buildBriefsLaceCanvas(512), renderer, true);
  briefsLace.wrapT = THREE.ClampToEdgeWrapping;
  const briefsSatin = makeCanvasTex(buildBriefsSatinCanvas(512), renderer, true);
  briefsSatin.wrapT = THREE.ClampToEdgeWrapping;
  const briefsCotton = makeCanvasTex(buildBriefsCottonCanvas(512), renderer, true);
  briefsCotton.wrapT = THREE.ClampToEdgeWrapping;

  return {
    fishnetWide,
    fishnetFine,
    floralLace,
    polkaDot,
    woolFlannel,
    tartanSlate,
    tartanCrimson,
    ivoryWool,
    briefsLace,
    briefsSatin,
    briefsCotton,
    dispose: () => {
      fishnetWide.dispose();
      fishnetFine.dispose();
      floralLace.dispose();
      polkaDot.dispose();
      woolFlannel.dispose();
      tartanSlate.dispose();
      tartanCrimson.dispose();
      ivoryWool.dispose();
      briefsLace.dispose();
      briefsSatin.dispose();
      briefsCotton.dispose();
    },
  };
}
