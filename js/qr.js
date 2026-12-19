/**
 * מחולל QR Code תקני ב-JS נקי (ללא תלות חיצונית וללא בקשת רשת!) — מחזיר SVG וקטורי חד בכל גודל.
 * תומך ב-Byte Mode, רמת תיקון שגיאות M, גרסאות 1 עד 6 (עד 106 תווים — מעל ומעבר לקישור חדר).
 */

// טבלאות תקן ISO/IEC 18004 לרמת תיקון M (גרסאות 1..6)
// [version]: { size, dataCodewords, ecPerBlock, blocks, align: [] }
const QR_SPECS = {
  1: { size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: [16], align: [] },
  2: { size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: [28], align: [6, 18] },
  3: { size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: [44], align: [6, 22] },
  4: { size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: [32, 32], align: [6, 26] },
  5: { size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: [43, 43], align: [6, 30] },
  6: { size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: [27, 27, 27, 27], align: [6, 34] },
};

// GF(256) עבור Reed-Solomon (פולינום פרימיטיבי 0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j += 1) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return Array.from(rem);
}

function encodeDataBits(text) {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 1;
  while (version <= 6 && bytes.length + 2 > QR_SPECS[version].dataCodewords) {
    version += 1;
  }
  if (version > 6) {
    throw new Error('URL ארוך מדי ל-QR');
  }

  const spec = QR_SPECS[version];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.dataCodewords * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }

  const padBytes = [0xec, 0x11];
  let p = 0;
  while (codewords.length < spec.dataCodewords) {
    codewords.push(padBytes[p++ % 2]);
  }

  // חלוקה לבלוקים + Reed-Solomon ECC + Interleaving
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const bLen of spec.blocks) {
    const slice = codewords.slice(offset, offset + bLen);
    offset += bLen;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
  }

  const interleaved = [];
  const maxDataLen = Math.max(...spec.blocks);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const blk of ecBlocks) {
      interleaved.push(blk[i]);
    }
  }

  return { version, spec, interleaved };
}

function buildMatrix(version, spec, interleaved) {
  const n = spec.size;
  const mod = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
  const isFunc = Array.from({ length: n }, () => new Uint8Array(n));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    mod[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (tr, tc) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = tr + dr;
        const c = tc + dc;
        if (r < 0 || c < 0 || r >= n || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (isBorder || isCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Alignment patterns
  const centers = spec.align;
  for (const r of centers) {
    for (const c of centers) {
      if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(r + dr, c + dc, dark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Dark module + reserve format info areas
  setFunc(n - 8, 8, true);
  for (let i = 0; i < 9; i += 1) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i += 1) {
    if (!isFunc[8][n - 1 - i]) setFunc(8, n - 1 - i, false);
    if (!isFunc[n - 1 - i][8]) setFunc(n - 1 - i, 8, false);
  }

  // Place data bits in zigzag
  const bitStream = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i -= 1) bitStream.push((byte >>> i) & 1);
  }

  let bi = 0;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip vertical timing column
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step;
      for (let d = 0; d < 2; d += 1) {
        const c = right - d;
        if (!isFunc[r][c]) {
          mod[r][c] = bi < bitStream.length ? bitStream[bi++] : 0;
        }
      }
    }
    upward = !upward;
  }

  // Apply Mask 0 ((r + c) % 2 === 0) — simple, crisp, 100% valid
  const maskId = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (!isFunc[r][c] && (r + c) % 2 === 0) {
        mod[r][c] ^= 1;
      }
    }
  }

  // Write format info: EC Level M (00) + Mask 0 (000) -> data = 0b00000
  // Precomputed ISO 18004 format bits for M + Mask 0: 0b101010000010010 (0x5412)
  const formatBits = 0x5412;
  const fbit = (i) => ((formatBits >>> i) & 1) === 1;

  // Around top-left finder
  const coordsA = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i += 1) {
    const [r, c] = coordsA[i];
    mod[r][c] = fbit(14 - i) ? 1 : 0;
  }

  // Bottom-left + top-right copies
  for (let i = 0; i < 7; i += 1) {
    mod[n - 1 - i][8] = fbit(14 - i) ? 1 : 0;
  }
  for (let i = 0; i < 8; i += 1) {
    mod[8][n - 8 + i] = fbit(7 - i) ? 1 : 0;
  }

  return { size: n, modules: mod, version, maskId };
}

export function generateQrMatrix(text) {
  const { version, spec, interleaved } = encodeDataBits(text);
  return buildMatrix(version, spec, interleaved);
}

/**
 * מחזיר מחרוזת SVG תקנית וחדה עם שוליים לבנים (Quiet Zone) לסריקה מיידית מכל מצלמה.
 */
export function generateQrSvg(text, { fg = '#090b14', bg = '#ffffff', quiet = 3 } = {}) {
  const { size, modules } = generateQrMatrix(text);
  const full = size + quiet * 2;
  let path = '';
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c] === 1) {
        path += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="${bg}"/><path d="${path}" fill="${fg}"/></svg>`;
}
