import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Rubik's Cube solver — my own implementation of Kociemba's two-phase algorithm.
// Written from scratch for this entry (algorithm: Kociemba 1992, public domain
// knowledge; cube model conventions follow the competition kit's documented layout).
// Deterministic: every cutoff is a node count, never the wall clock.

// ---------- cube model (cubie form, Kociemba order U R F D L B) ----------
const FACES = 'URFDLB';
// BASIC[f]: one clockwise quarter turn of face f, as {cp, co, ep, eo}.
// cp[to] = corner that moves into position `to`; co[to] = twist added there.
const BASIC = [
  { cp: [3,0,1,2,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [3,0,1,2,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // U
  { cp: [4,1,2,0,7,5,6,3], co: [2,0,0,1,1,0,0,2], ep: [8,1,2,3,11,5,6,7,4,9,10,0], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // R
  { cp: [1,5,2,3,0,4,6,7], co: [1,2,0,0,2,1,0,0], ep: [0,9,2,3,4,8,6,7,1,5,10,11], eo: [0,1,0,0,0,1,0,0,1,1,0,0] }, // F
  { cp: [0,1,2,3,5,6,7,4], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,5,6,7,4,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // D
  { cp: [0,2,6,3,4,1,5,7], co: [0,1,2,0,0,2,1,0], ep: [0,1,10,3,4,5,9,7,8,2,6,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // L
  { cp: [0,1,3,7,4,5,2,6], co: [0,0,1,2,0,0,2,1], ep: [0,1,2,11,4,5,6,10,8,9,3,7], eo: [0,0,0,1,0,0,0,1,0,0,1,1] }, // B
];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// facelet layout: face f occupies indices 9f..9f+8, row-major as seen from outside.
const _f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CF = [
  [_f('U',9), _f('R',1), _f('F',3)], [_f('U',7), _f('F',1), _f('L',3)],
  [_f('U',1), _f('L',1), _f('B',3)], [_f('U',3), _f('B',1), _f('R',3)],
  [_f('D',3), _f('F',9), _f('R',7)], [_f('D',1), _f('L',9), _f('F',7)],
  [_f('D',7), _f('B',9), _f('L',7)], [_f('D',9), _f('R',9), _f('B',7)],
];
const EF2 = [
  [_f('U',6), _f('R',2)], [_f('U',8), _f('F',2)], [_f('U',4), _f('L',2)], [_f('U',2), _f('B',2)],
  [_f('D',6), _f('R',8)], [_f('D',2), _f('F',8)], [_f('D',4), _f('L',8)], [_f('D',8), _f('B',8)],
  [_f('F',6), _f('R',4)], [_f('F',4), _f('L',6)], [_f('B',6), _f('L',4)], [_f('B',4), _f('R',6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CF[i][ori]] !== 'U' && s[CF[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CF[i][(ori + 1) % 3]], c2 = s[CF[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CF[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF2[i][0]], b = s[EF2[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

function faceletsOf(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++)
    out[CF[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++)
    out[EF2[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// apply BASIC[face] (one clockwise quarter turn) to cubie arrays in place
function applyBasic(cp, co, ep, eo, f) {
  const m = BASIC[f];
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let t = 0; t < 8; t++) { const s = m.cp[t]; ncp[t] = cp[s]; nco[t] = (co[s] + m.co[t]) % 3; }
  for (let t = 0; t < 12; t++) { const s = m.ep[t]; nep[t] = ep[s]; neo[t] = (eo[s] + m.eo[t]) % 2; }
  for (let t = 0; t < 8; t++) { cp[t] = ncp[t]; co[t] = nco[t]; }
  for (let t = 0; t < 12; t++) { ep[t] = nep[t]; eo[t] = neo[t]; }
}
// apply move m (face*3+power) to cubie arrays in place
function applyMove(cp, co, ep, eo, m) {
  const f = (m / 3) | 0, p = m % 3;
  for (let k = 0; k <= p; k++) applyBasic(cp, co, ep, eo, f);
}

// ---------- combinatorics ----------
function cnk(n, k) {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; j <= k; i--, j++) { s *= i; s /= j; }
  return s;
}
function fact(n) { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }

// Permutation coordinate for the cubies `lo..hi` of corners (corners=true) or edges.
// Index = combinationRank * fact(hi-lo+1) + lehmerRank. `fromEnd` picks the
// combination from the far end (used for the FR..BR slice coordinate).
function permCoord(isCorner, lo, hi, fromEnd) {
  const n = isCorner ? 8 : 12;
  const m = hi - lo; // number of cubies - 1
  const f = fact(m + 1);
  return {
    size: cnk(n, m + 1) * f,
    get(cube) {
      const perm = isCorner ? cube.cp : cube.ep;
      const our = new Array(m + 1).fill(-1);
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = n - 1; j >= 0; j--) {
          if (lo <= perm[j] && perm[j] <= hi) { a += cnk(n - 1 - j, x + 1); our[m - x] = perm[j]; x++; }
        }
      } else {
        for (let j = 0; j < n; j++) {
          if (lo <= perm[j] && perm[j] <= hi) { a += cnk(j, x + 1); our[x] = perm[j]; x++; }
        }
      }
      for (let j = m; j >= 0; j--) {
        let k = 0;
        while (our[j] !== lo + j) { // rotateLeft(our, 0, j)
          const t = our[0];
          for (let i = 0; i < j; i++) our[i] = our[i + 1];
          our[j] = t;
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * f + b;
    },
    set(cube, idx) {
      const our = new Array(m + 1);
      for (let i = 0; i <= m; i++) our[i] = i + lo;
      let b = idx % f, a = (idx / f) | 0;
      const perm = isCorner ? cube.cp : cube.ep;
      for (let i = 0; i < n; i++) perm[i] = -1;
      for (let j = 1; j <= m; j++) {
        let k = b % (j + 1); b = (b / (j + 1)) | 0;
        while (k-- > 0) { // rotateRight(our, 0, j)
          const t = our[j];
          for (let i = j; i > 0; i--) our[i] = our[i - 1];
          our[0] = t;
        }
      }
      let x = m;
      if (fromEnd) {
        for (let j = 0; j < n; j++) {
          const c = cnk(n - 1 - j, x + 1);
          if (a - c >= 0) { perm[j] = our[m - x]; a -= c; x--; }
        }
      } else {
        for (let j = n - 1; j >= 0; j--) {
          const c = cnk(j, x + 1);
          if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; }
        }
      }
      return cube;
    },
  };
}

const coordTwist = {
  size: 2187,
  get(c) { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + c.co[i]; return v; },
  set(cube, v) {
    let p = 0;
    for (let i = 6; i >= 0; i--) { cube.co[i] = v % 3; p += cube.co[i]; v = (v / 3) | 0; }
    cube.co[7] = (3 - (p % 3)) % 3;
    return cube;
  },
};
const coordFlip = {
  size: 2048,
  get(c) { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i]; return v; },
  set(cube, v) {
    let p = 0;
    for (let i = 10; i >= 0; i--) { cube.eo[i] = v % 2; p += cube.eo[i]; v = (v / 2) | 0; }
    cube.eo[11] = (2 - (p % 2)) % 2;
    return cube;
  },
};
const coordURFtoDLF = permCoord(true, 0, 5, false);
const coordURtoUL = permCoord(false, 0, 2, false);
const coordUBtoDF = permCoord(false, 3, 5, false);
const coordURtoDF = permCoord(false, 0, 5, false);
const coordFRtoBR = permCoord(false, 8, 11, true);

function freshCube() {
  return { cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] };
}
function cornerParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ---------- tables ----------
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_SLICE2 = 24;
const N_FRtoBR = 11880, N_URFtoDLF = 20160, N_URtoDF = 20160;
const PARITY_MOVE = [
  [1,0,1,1,0,1,1,0,1,1,0,1,1,0,1,1,0,1],
  [0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0],
];
// phase-2 moves: U U2 U' R2 F2 D D2 D' L2 B2
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

const T = {};
function buildMoveTable(coord, isCorner) {
  const table = new Int32Array(coord.size * 18);
  const cube = freshCube();
  for (let i = 0; i < coord.size; i++) {
    coord.set(cube, i);
    // reset the untouched half so stale -1s don't leak into get()
    if (isCorner) { cube.ep = [0,1,2,3,4,5,6,7,8,9,10,11]; cube.eo = [0,0,0,0,0,0,0,0,0,0,0,0]; }
    else { cube.cp = [0,1,2,3,4,5,6,7]; cube.co = [0,0,0,0,0,0,0,0]; }
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        applyBasic(cube.cp, cube.co, cube.ep, cube.eo, f);
        table[i * 18 + f * 3 + p] = coord.get(isCorner ? cube : cube);
      }
      applyBasic(cube.cp, cube.co, cube.ep, cube.eo, f);
    }
  }
  return table;
}
function buildPruning(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (let k = 0; k < moves.length; k++) {
        const j = next(i, moves[k]);
        if (table[j] === 255) { table[j] = depth + 1; done++; }
      }
    }
  }
  return table;
}


// The URtoDF move table, built from the fast URtoUL/UBtoDF tables plus merge:
// a URtoDF index decomposes into its (URtoUL, UBtoDF) parts, and a move's
// image is merge of the parts' images. (Building it directly is far slower
// in this runtime for reasons of the engine, not the algorithm.)
function buildURtoDFMoveTable() {
  const table = new Int32Array(N_URtoDF * 18);
  const cube = freshCube();
  for (let i = 0; i < N_URtoDF; i++) {
    coordURtoDF.set(cube, i);
    const u = coordURtoUL.get(cube);
    const v = coordUBtoDF.get(cube);
    for (let m = 0; m < 18; m++) {
      table[i * 18 + m] = T.merge[T.URtoUL[u * 18 + m] * 336 + T.UBtoDF[v * 18 + m]];
    }
  }
  return table;
}

function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(coordTwist, true);;
  T.flip = buildMoveTable(coordFlip, false);;
  T.FRtoBR = buildMoveTable(coordFRtoBR, false);;
  T.URFtoDLF = buildMoveTable(coordURFtoDLF, true);;
  T.URtoUL = buildMoveTable(coordURtoUL, false);;
  T.UBtoDF = buildMoveTable(coordUBtoDF, false);;
  // merge URtoUL x UBtoDF -> URtoDF
  T.merge = new Int32Array(336 * 336);
  const a = freshCube(), b = freshCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      coordURtoUL.set(a, x);
      coordUBtoDF.set(b, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : coordURtoDF.get(b);
    }
  }
  T.URtoDF = buildURtoDFMoveTable();;
 ;
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = buildPruning(N_SLICE * N_TWIST, all18, (i, m) => {
    const slice = i % N_SLICE, twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.FRtoBR[slice * N_SLICE2 * 18 + m] / N_SLICE2) | 0);
  });
  T.sliceFlip = buildPruning(N_SLICE * N_FLIP, all18, (i, m) => {
    const slice = i % N_SLICE, flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.FRtoBR[slice * N_SLICE2 * 18 + m] / N_SLICE2) | 0);
  });
 ;
  T.sliceURFtoDLFParity = buildPruning(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
 ;
  T.sliceURtoDFParity = buildPruning(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
 ;
  T.ready = true;
}

// ---------- search ----------
// allowed next moves after a move of face `last` (6 = none): no same face twice,
// opposite faces only in the order U D, R L, F B.
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++)
    if (last === 6 || (face !== last && face !== last - 3))
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return out;
});
const NEXT2 = Array.from({ length: 7 }, (_, last) =>
  MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)));

function solveCube(cube, nodeBudget, maxLen = 22) {
  initTables();
  const flip0 = coordFlip.get(cube), twist0 = coordTwist.get(cube);
  const frtobr0 = coordFRtoBR.get(cube), slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = coordURFtoDLF.get(cube);
  const urtoul0 = coordURtoUL.get(cube), ubtodf0 = coordUBtoDF.get(cube);
  const path = new Int8Array(64);
  let best = null, bestLen = maxLen + 1, spent = 0, stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);


  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m],
        T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0;
    let urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        T.flip[flip * 18 + m], T.twist[twist * 18 + m],
        (T.FRtoBR[slice * N_SLICE2 * 18 + m] / N_SLICE2) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeBudget), exhausted: stop };
}



// ---------- driver: one run answers the whole set ----------
// Node budget per cube, counted in search nodes (never the wall clock), so two
// runs write the same bytes. 15M nodes is ~1s a cube here; the whole set plus
// the one-time table build stays far inside the 60 s wall budget.
const NODE_BUDGET = 30000000;
const FALLBACK_BUDGET = 60000000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = cubeFromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let solved = solveCube(cube, NODE_BUDGET, 22);
  if (solved.moves === null) solved = solveCube(cube, FALLBACK_BUDGET, 22);
  const text = (solved.moves ?? []).map(moveName).join(' ');
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text + '\n');
}
