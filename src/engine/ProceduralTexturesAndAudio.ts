import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export class ProceduralTextureFactory {
  private cache = new Map<string, THREE.CanvasTexture>();

  private registerTexture(
    key: string,
    canvas: HTMLCanvasElement,
    repeatX: number,
    repeatY: number,
    isColor: boolean
  ): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getConcreteTexture(repeatX = 4, repeatY = 4): THREE.CanvasTexture {
    return this.getConcretePbr(repeatX, repeatY).map;
  }

  getConcretePbr(repeatX = 4, repeatY = 4): PbrTextureSet {
    const mapKey = `concrete_map_${repeatX}_${repeatY}`;
    const bumpKey = `concrete_bump_${repeatX}_${repeatY}`;
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }

    const size = 256;
    const rng = mulberry32(104729);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = '#7b8085';
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#808080';
    b.fillRect(0, 0, size, size);

    // Subtle poured concrete weathering blotches
    for (let i = 0; i < 45; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rad = 14 + rng() * 34;
      const dark = rng() > 0.5;
      c.fillStyle = dark ? 'rgba(55,60,66,0.12)' : 'rgba(170,175,180,0.09)';
      c.beginPath();
      c.arc(x, y, rad, 0, Math.PI * 2);
      c.fill();
    }

    // Fine aggregate mineral grain
    for (let i = 0; i < 4200; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const v = 96 + Math.floor(rng() * 52);
      const sz = 1 + rng() * 2.5;
      c.fillStyle = `rgba(${v},${v + 1},${v + 3},0.34)`;
      c.fillRect(x, y, sz, sz);
      const bv = 95 + Math.floor(rng() * 65);
      b.fillStyle = `rgba(${bv},${bv},${bv},0.55)`;
      b.fillRect(x, y, sz, sz);
    }

    // Architectural formwork panel seams + rain streaks + tie-rod dimples
    c.strokeStyle = 'rgba(32, 37, 43, 0.52)';
    c.lineWidth = 2;
    b.strokeStyle = '#303030';
    b.lineWidth = 2.5;
    for (const py of [0, 128]) {
      c.strokeRect(1, py + 1, size - 2, 126);
      b.strokeRect(1, py + 1, size - 2, 126);
      // Rain drip beneath seam
      const grad = c.createLinearGradient(0, py + 2, 0, py + 26);
      grad.addColorStop(0, 'rgba(28,32,36,0.22)');
      grad.addColorStop(1, 'rgba(28,32,36,0)');
      c.fillStyle = grad;
      c.fillRect(0, py + 2, size, 24);
    }
    c.beginPath();
    c.moveTo(128, 0);
    c.lineTo(128, 128);
    c.stroke();
    b.beginPath();
    b.moveTo(128, 0);
    b.lineTo(128, 128);
    b.stroke();

    // Formwork tie holes
    for (const [hx, hy] of [[32, 32], [96, 32], [160, 32], [224, 32], [32, 160], [96, 160], [160, 160], [224, 160]]) {
      c.fillStyle = 'rgba(30,34,38,0.65)';
      c.beginPath();
      c.arc(hx, hy, 3, 0, Math.PI * 2);
      c.fill();
      b.fillStyle = '#1a1a1a';
      b.beginPath();
      b.arc(hx, hy, 3.5, 0, Math.PI * 2);
      b.fill();
    }

    return {
      map: this.registerTexture(mapKey, colCanvas, repeatX, repeatY, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, repeatX, repeatY, false),
    };
  }

  getSteelPlateTexture(repeatX = 2, repeatY = 2): THREE.CanvasTexture {
    return this.getSteelPlatePbr(repeatX, repeatY).map;
  }

  getSteelPlatePbr(repeatX = 2, repeatY = 2): PbrTextureSet {
    const mapKey = `steel_map_${repeatX}_${repeatY}`;
    const bumpKey = `steel_bump_${repeatX}_${repeatY}`;
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }

    const size = 256;
    const rng = mulberry32(44921);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = '#4a535e';
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#707070';
    b.fillRect(0, 0, size, size);

    // Brushed metallic grain
    for (let i = 0; i < 600; i++) {
      const y = rng() * size;
      const v = 64 + Math.floor(rng() * 32);
      c.fillStyle = `rgba(${v},${v + 6},${v + 12},0.22)`;
      c.fillRect(0, y, size, 1);
    }

    // Diamond tread pattern
    c.fillStyle = '#687482';
    b.fillStyle = '#dadada';
    for (let y = 8; y < size; y += 16) {
      for (let x = 8; x < size; x += 16) {
        const ang = ((x + y) % 32 === 0 ? 45 : -45) * (Math.PI / 180);
        c.save();
        c.translate(x, y);
        c.rotate(ang);
        c.fillRect(-3.5, -1.2, 7, 2.4);
        c.restore();

        b.save();
        b.translate(x, y);
        b.rotate(ang);
        b.fillRect(-3.5, -1.2, 7, 2.4);
        b.restore();
      }
    }
    c.strokeStyle = 'rgba(20, 24, 30, 0.6)';
    c.lineWidth = 3;
    c.strokeRect(2, 2, size - 4, size - 4);
    b.strokeStyle = '#252525';
    b.lineWidth = 3;
    b.strokeRect(2, 2, size - 4, size - 4);

    return {
      map: this.registerTexture(mapKey, colCanvas, repeatX, repeatY, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, repeatX, repeatY, false),
    };
  }

  getGunmetalPbr(baseHex = '#3a414b'): PbrTextureSet {
    const mapKey = `gunmetal_map_${baseHex}`;
    const bumpKey = `gunmetal_bump_${baseHex}`;
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }
    const size = 256;
    const rng = mulberry32(91823);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = baseHex;
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#808080';
    b.fillRect(0, 0, size, size);

    // Anodized horizontal micro-brush + subtle machining marks
    for (let i = 0; i < 1200; i++) {
      const y = rng() * size;
      const x = rng() * size;
      const len = 18 + rng() * 90;
      const light = rng() > 0.5;
      c.fillStyle = light ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.055)';
      c.fillRect(x, y, len, 1);
      b.fillStyle = light ? 'rgba(220,220,220,0.22)' : 'rgba(50,50,50,0.22)';
      b.fillRect(x, y, len, 1);
    }

    // Subtle edge wear & panel grooves
    c.strokeStyle = 'rgba(215, 225, 235, 0.14)';
    c.lineWidth = 1.5;
    c.strokeRect(6, 6, size - 12, size - 12);
    b.strokeStyle = '#505050';
    b.lineWidth = 2;
    b.strokeRect(6, 6, size - 12, size - 12);

    return {
      map: this.registerTexture(mapKey, colCanvas, 2, 2, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, 2, 2, false),
    };
  }

  getTacticalFabricPbr(baseHex = '#2e353f', camoAccentHex = '#1e242c'): PbrTextureSet {
    const mapKey = `fabric_map_${baseHex}_${camoAccentHex}`;
    const bumpKey = `fabric_bump_${baseHex}_${camoAccentHex}`;
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }
    const size = 256;
    const rng = mulberry32(77319);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = baseHex;
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#787878';
    b.fillRect(0, 0, size, size);

    // Subtle multi-cam tactical patches
    for (let i = 0; i < 28; i++) {
      c.fillStyle = i % 2 === 0 ? camoAccentHex : 'rgba(255,255,255,0.045)';
      c.globalAlpha = 0.35;
      c.beginPath();
      c.ellipse(rng() * size, rng() * size, 12 + rng() * 34, 8 + rng() * 20, rng() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    // Ripstop crosshatch grid weave (iconic Cordura / tactical BDU look!)
    c.strokeStyle = 'rgba(0,0,0,0.16)';
    c.lineWidth = 1;
    b.strokeStyle = '#a8a8a8';
    b.lineWidth = 1;
    for (let k = 0; k < size; k += 8) {
      c.beginPath();
      c.moveTo(k, 0);
      c.lineTo(k, size);
      c.moveTo(0, k);
      c.lineTo(size, k);
      c.stroke();

      b.beginPath();
      b.moveTo(k, 0);
      b.lineTo(k, size);
      b.moveTo(0, k);
      b.lineTo(size, k);
      b.stroke();
    }

    return {
      map: this.registerTexture(mapKey, colCanvas, 3, 3, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, 3, 3, false),
    };
  }

  getCarbonKevlarPbr(): PbrTextureSet {
    const mapKey = 'kevlar_map';
    const bumpKey = 'kevlar_bump';
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }
    const size = 128;
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = '#20262e';
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#606060';
    b.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 8) {
      for (let x = 0; x < size; x += 8) {
        const alt = ((x + y) / 8) % 2 === 0;
        c.fillStyle = alt ? '#2b333e' : '#1b2028';
        c.fillRect(x, y, 7, 7);
        b.fillStyle = alt ? '#b8b8b8' : '#4a4a4a';
        b.fillRect(x + 1, y + 1, 6, 6);
      }
    }

    return {
      map: this.registerTexture(mapKey, colCanvas, 4, 4, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, 4, 4, false),
    };
  }

  getAsphaltPbr(repeatX = 2, repeatY = 24): PbrTextureSet {
    const mapKey = `asphalt_map_${repeatX}_${repeatY}`;
    const bumpKey = `asphalt_bump_${repeatX}_${repeatY}`;
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }
    const size = 256;
    const rng = mulberry32(55109);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = '#363c43';
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#7c7c7c';
    b.fillRect(0, 0, size, size);

    for (let i = 0; i < 5500; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const v = 38 + Math.floor(rng() * 44);
      c.fillStyle = `rgba(${v},${v + 2},${v + 5},0.48)`;
      c.fillRect(x, y, 2, 2);
      const bv = 70 + Math.floor(rng() * 110);
      b.fillStyle = `rgb(${bv},${bv},${bv})`;
      b.fillRect(x, y, 2, 2);
    }

    // Subtle tire wear lanes
    c.fillStyle = 'rgba(20,23,28,0.16)';
    c.fillRect(42, 0, 36, size);
    c.fillRect(178, 0, 36, size);

    return {
      map: this.registerTexture(mapKey, colCanvas, repeatX, repeatY, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, repeatX, repeatY, false),
    };
  }

  getTileFloorTexture(repeatX = 8, repeatY = 8): THREE.CanvasTexture {
    const key = `tile_${repeatX}_${repeatY}`;
    if (this.cache.has(key)) return this.cache.get(key)!;

    const rng = mulberry32(8321);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4a5057';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 64) {
      for (let x = 0; x < 256; x += 64) {
        const shade = 74 + ((x / 64 + y / 64) % 2) * 10 + Math.floor(rng() * 6);
        ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 9})`;
        ctx.fillRect(x + 2, y + 2, 60, 60);
      }
    }
    return this.registerTexture(key, canvas, repeatX, repeatY, true);
  }

  getContainerTexture(baseHex = '#2a564c'): THREE.CanvasTexture {
    return this.getContainerPbr(baseHex).map;
  }

  getContainerPbr(baseHex = '#2a564c'): PbrTextureSet {
    const mapKey = `container_map_${baseHex}`;
    const bumpKey = `container_bump_${baseHex}`;
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }

    const rng = mulberry32(31907);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = 256;
    colCanvas.height = 256;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = 256;
    bumpCanvas.height = 256;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = baseHex;
    c.fillRect(0, 0, 256, 256);
    b.fillStyle = '#808080';
    b.fillRect(0, 0, 256, 256);

    for (let x = 0; x < 256; x += 16) {
      c.fillStyle = 'rgba(0,0,0,0.24)';
      c.fillRect(x, 0, 6, 256);
      c.fillStyle = 'rgba(255,255,255,0.1)';
      c.fillRect(x + 6, 0, 4, 256);

      b.fillStyle = '#383838';
      b.fillRect(x, 0, 6, 256);
      b.fillStyle = '#d4d4d4';
      b.fillRect(x + 6, 0, 6, 256);
    }

    // Weathering scuffs + stenciled cargo markings
    for (let i = 0; i < 65; i++) {
      c.fillStyle = rng() > 0.5 ? 'rgba(92, 46, 28, 0.16)' : 'rgba(230,235,240,0.08)';
      c.fillRect(rng() * 256, rng() * 256, 4 + rng() * 14, 2 + rng() * 6);
    }
    c.fillStyle = 'rgba(240, 244, 248, 0.24)';
    c.fillRect(18, 36, 92, 18);
    c.fillRect(18, 60, 52, 8);

    return {
      map: this.registerTexture(mapKey, colCanvas, 1, 1, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, 1, 1, false),
    };
  }

  getTerrainTexture(repeatX = 28, repeatY = 28): THREE.CanvasTexture {
    return this.getTerrainPbr(repeatX, repeatY).map;
  }

  getTerrainPbr(repeatX = 28, repeatY = 28): PbrTextureSet {
    const mapKey = `terrain_map_${repeatX}_${repeatY}`;
    const bumpKey = `terrain_bump_${repeatX}_${repeatY}`;
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }

    const size = 256;
    const rng = mulberry32(60193);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = '#5a5847';
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#787878';
    b.fillRect(0, 0, size, size);

    // Alpine moss & dry earth patches
    for (let i = 0; i < 70; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 8 + rng() * 28;
      c.fillStyle = i % 3 === 0 ? 'rgba(64, 82, 52, 0.28)' : i % 3 === 1 ? 'rgba(116, 104, 82, 0.24)' : 'rgba(68, 62, 50, 0.25)';
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }

    for (let i = 0; i < 4800; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 70 + Math.floor(rng() * 44);
      const g = 68 + Math.floor(rng() * 42);
      const bl = 52 + Math.floor(rng() * 28);
      c.fillStyle = `rgba(${r},${g},${bl},0.46)`;
      c.fillRect(x, y, 2.5, 2.5);
      const bv = 60 + Math.floor(rng() * 135);
      b.fillStyle = `rgb(${bv},${bv},${bv})`;
      b.fillRect(x, y, 2.5, 2.5);
    }

    return {
      map: this.registerTexture(mapKey, colCanvas, repeatX, repeatY, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, repeatX, repeatY, false),
    };
  }

  getWoodPbr(): PbrTextureSet {
    const mapKey = 'wood_map';
    const bumpKey = 'wood_bump';
    if (this.cache.has(mapKey) && this.cache.has(bumpKey)) {
      return { map: this.cache.get(mapKey)!, bumpMap: this.cache.get(bumpKey)! };
    }
    const size = 256;
    const rng = mulberry32(23819);
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const c = colCanvas.getContext('2d')!;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const b = bumpCanvas.getContext('2d')!;

    c.fillStyle = '#764d2f';
    c.fillRect(0, 0, size, size);
    b.fillStyle = '#808080';
    b.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 2) {
      const shade = Math.sin(y * 0.17) * 14 + (rng() - 0.5) * 16;
      c.fillStyle = `rgba(${Math.max(40, Math.min(180, 118 + shade))}, ${Math.max(25, Math.min(140, 76 + shade * 0.7))}, ${Math.max(15, Math.min(100, 44 + shade * 0.5))}, 0.55)`;
      c.fillRect(0, y, size, 2);
      const bv = Math.max(40, Math.min(220, 128 + shade * 2));
      b.fillStyle = `rgb(${bv},${bv},${bv})`;
      b.fillRect(0, y, size, 2);
    }

    return {
      map: this.registerTexture(mapKey, colCanvas, 2, 2, true),
      bumpMap: this.registerTexture(bumpKey, bumpCanvas, 2, 2, false),
    };
  }

  getReticleTexture(style: 'reddot' | 'holo' | 'acog4x' | 'sniper6x'): THREE.CanvasTexture {
    const key = `reticle_${style}`;
    if (this.cache.has(key)) return this.cache.get(key)!;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    const c = 128;

    if (style === 'reddot') {
      const grad = ctx.createRadialGradient(c, c, 1, c, c, 16);
      grad.addColorStop(0, '#ff3333');
      grad.addColorStop(0.4, 'rgba(255,40,40,0.85)');
      grad.addColorStop(1, 'rgba(255,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c, c, 16, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'holo') {
      ctx.strokeStyle = '#ff3838';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c, c, 44, 0, Math.PI * 2);
      ctx.stroke();
      for (const a of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * 34, c + Math.sin(a) * 34);
        ctx.lineTo(c + Math.cos(a) * 56, c + Math.sin(a) * 56);
        ctx.stroke();
      }
      ctx.fillStyle = '#ff4444';
      ctx.beginPath();
      ctx.arc(c, c, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'acog4x') {
      ctx.strokeStyle = 'rgba(10, 14, 18, 0.92)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, c);
      ctx.lineTo(c - 18, c);
      ctx.moveTo(c + 18, c);
      ctx.lineTo(256, c);
      ctx.moveTo(c, c + 12);
      ctx.lineTo(c, 256);
      ctx.stroke();

      ctx.strokeStyle = '#0dd39e';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(c - 14, c + 10);
      ctx.lineTo(c, c - 4);
      ctx.lineTo(c + 14, c + 10);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(13, 211, 158, 0.85)';
      ctx.lineWidth = 2;
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.moveTo(c - 10 + i, c + 24 * i);
        ctx.lineTo(c + 10 - i, c + 24 * i);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = 'rgba(12, 16, 20, 0.94)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, c);
      ctx.lineTo(256, c);
      ctx.moveTo(c, 0);
      ctx.lineTo(c, 256);
      ctx.stroke();

      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c, c, 4, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#111';
      for (let k = 1; k <= 4; k++) {
        ctx.fillRect(c + k * 20 - 1.5, c - 4, 3, 8);
        ctx.fillRect(c - k * 20 - 1.5, c - 4, 3, 8);
        ctx.fillRect(c - 4, c + k * 20 - 1.5, 8, 3);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const tex of this.cache.values()) {
      tex.dispose();
    }
    this.cache.clear();
  }
}

export type SurfaceAcousticType = 'concrete' | 'dirt' | 'metal';

export class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  public muted = false;
  private masterVolume = 0.85;
  private sfxVolume = 0.9;

  public setVolumes(master01: number, sfx01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, master01));
    this.sfxVolume = Math.max(0, Math.min(1, sfx01));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume * this.sfxVolume, this.ctx.currentTime, 0.02);
    }
  }

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume * this.sfxVolume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private getOutputNode(): AudioNode | null {
    return this.masterGain || this.ctx?.destination || null;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 1.6;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  playGunshot(caliber: string, suppressed: boolean, distMeters = 0, panX = 0, occluded = false): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const dest = this.getOutputNode();
    if (!dest) return;
    const now = this.ctx.currentTime;

    const atten = (distMeters <= 2 ? 1 : Math.max(0.035, 1 / (1 + distMeters * 0.075))) * (occluded ? 0.52 : 1.0);
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    const occFilter = this.ctx.createBiquadFilter();
    occFilter.type = 'lowpass';
    // Distance & wall occlusion progressively roll off high frequencies realistically
    const baseCutoff = occluded ? 780 : Math.max(1200, 12000 - distMeters * 95);
    occFilter.frequency.setValueAtTime(suppressed ? Math.min(baseCutoff, 1650) : baseCutoff, now);

    if (pan) {
      pan.pan.value = Math.max(-1, Math.min(1, panX));
      occFilter.connect(pan);
      pan.connect(dest);
    } else {
      occFilter.connect(dest);
    }

    // 1. Sub-bass chamber thump
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = suppressed ? 'sine' : 'triangle';
    const startFreq = caliber === '.338' ? 132 : caliber === '12G' ? 115 : caliber === '7.62x51' ? 165 : suppressed ? 175 : 225;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + (suppressed ? 0.075 : 0.145));
    oscGain.gain.setValueAtTime((suppressed ? 0.22 : 0.46) * atten, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (suppressed ? 0.095 : 0.19));
    osc.connect(oscGain);
    oscGain.connect(occFilter);
    osc.start(now);
    osc.stop(now + 0.21);

    // 2. Sharp supersonic transient crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = suppressed ? 'bandpass' : 'highpass';
    crackFilter.frequency.setValueAtTime(suppressed ? 1150 : 1850, now);
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime((suppressed ? 0.14 : 0.42) * atten, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + (suppressed ? 0.055 : 0.085));
    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(occFilter);
    crack.start(now);
    crack.stop(now + 0.1);

    // 3. Mechanical bolt snap (first-person / close range)
    if (distMeters < 4) {
      const bolt = this.ctx.createOscillator();
      const boltGain = this.ctx.createGain();
      bolt.type = 'square';
      bolt.frequency.setValueAtTime(1450, now + 0.018);
      bolt.frequency.exponentialRampToValueAtTime(520, now + 0.048);
      boltGain.gain.setValueAtTime(0.075, now + 0.018);
      boltGain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);
      bolt.connect(boltGain);
      boltGain.connect(occFilter);
      bolt.start(now + 0.018);
      bolt.stop(now + 0.058);
    }

    // 4. Valley reverb tail (for unsuppressed shots)
    if (!suppressed) {
      const tail = this.ctx.createBufferSource();
      tail.buffer = this.noiseBuffer;
      const tailFilter = this.ctx.createBiquadFilter();
      tailFilter.type = 'bandpass';
      tailFilter.frequency.setValueAtTime(caliber === '.338' ? 880 : 1280, now + 0.04);
      tailFilter.Q.value = 0.65;
      const tailGain = this.ctx.createGain();
      const tailDur = caliber === '.338' ? 0.58 : 0.34;
      tailGain.gain.setValueAtTime(0.24 * atten, now + 0.03);
      tailGain.gain.exponentialRampToValueAtTime(0.001, now + tailDur);
      tail.connect(tailFilter);
      tailFilter.connect(tailGain);
      tailGain.connect(occFilter);
      tail.start(now + 0.03);
      tail.stop(now + tailDur + 0.02);
    }
  }

  playImpactSound(surface: 'concrete' | 'metal' | 'dirt', distMeters = 0): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const dest = this.getOutputNode();
    if (!dest) return;
    const atten = Math.max(0.04, 1 / (1 + distMeters * 0.1));
    if (surface === 'metal') {
      this.playTone(1650 + Math.random() * 400, 620, 0.09, 0.14 * atten, 'triangle');
    } else {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = surface === 'concrete' ? 1400 : 620;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16 * atten, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      src.connect(filter);
      filter.connect(g);
      g.connect(dest);
      src.start(now);
      src.stop(now + 0.085);
    }
  }

  playDryFire(): void {
    this.playTone(920, 420, 0.04, 0.12, 'square');
  }

  playReload(): void {
    this.playTone(320, 180, 0.06, 0.15, 'triangle');
    setTimeout(() => this.playTone(460, 620, 0.07, 0.16, 'square'), 220);
    setTimeout(() => this.playTone(720, 420, 0.06, 0.13, 'sawtooth'), 980);
  }

  playFootstep(sprint: boolean, surface: SurfaceAcousticType = 'concrete'): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const dest = this.getOutputNode();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = surface === 'metal' ? 'bandpass' : 'lowpass';
    filter.frequency.value =
      surface === 'metal' ? (sprint ? 1280 : 920) : surface === 'dirt' ? (sprint ? 360 : 250) : sprint ? 520 : 340;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime((sprint ? 0.14 : 0.075) * (surface === 'metal' ? 1.15 : 1.0), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now);
    src.stop(now + 0.11);
  }

  playHitFeedback(type: 'flesh' | 'armor_block' | 'armor_break' | 'headshot' | 'kill'): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (type === 'armor_block') {
      this.playTone(540, 210, 0.08, 0.24, 'triangle');
    } else if (type === 'armor_break') {
      this.playTone(1350, 320, 0.16, 0.28, 'sawtooth');
    } else if (type === 'headshot') {
      this.playTone(1800, 1200, 0.09, 0.25, 'sine');
    } else if (type === 'kill') {
      this.playTone(980, 1480, 0.12, 0.22, 'sine');
    } else {
      this.playTone(620, 420, 0.05, 0.14, 'sine');
    }
  }

  playLootScanTick(tier: number): void {
    const pitch = tier >= 6 ? 1180 : tier === 5 ? 920 : 660;
    this.playTone(pitch, pitch * 1.05, 0.045, 0.09, 'sine');
  }

  playLootReveal(tier: number): void {
    if (tier >= 6) {
      this.playTone(110, 42, 0.75, 0.42, 'sawtooth');
      this.playTone(523.25, 1046.5, 0.45, 0.26, 'sine');
      setTimeout(() => this.playTone(784, 1568, 0.5, 0.22, 'triangle'), 110);
    } else if (tier === 5) {
      this.playTone(587.3, 880, 0.28, 0.22, 'sine');
      setTimeout(() => this.playTone(880, 1174, 0.3, 0.18, 'triangle'), 90);
    } else {
      this.playTone(460, 560, 0.09, 0.1, 'sine');
    }
  }

  playSkillSound(kind: 'exo' | 'heal' | 'smoke' | 'sonar' | 'shock' | 'grenade' | 'sonic_trap'): void {
    if (kind === 'exo') this.playTone(220, 680, 0.35, 0.24, 'sawtooth');
    else if (kind === 'heal') this.playTone(440, 880, 0.3, 0.2, 'sine');
    else if (kind === 'smoke') this.playTone(300, 120, 0.45, 0.22, 'triangle');
    else if (kind === 'sonar') this.playTone(1240, 1680, 0.3, 0.22, 'sine');
    else if (kind === 'shock') this.playTone(900, 260, 0.28, 0.25, 'sawtooth');
    else if (kind === 'grenade') this.playTone(130, 34, 0.55, 0.45, 'sawtooth');
    else if (kind === 'sonic_trap') this.playTone(480, 960, 0.25, 0.28, 'square');
  }

  playAlarmSiren(): void {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => this.playTone(520, 740, 0.38, 0.2, 'sawtooth'), i * 520);
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    volume: number,
    type: OscillatorType
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const dest = this.getOutputNode();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + durationSec);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}
