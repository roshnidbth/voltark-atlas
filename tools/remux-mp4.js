#!/usr/bin/env node
/*
 * Rewrites a fragmented MP4 (what Chrome's MediaRecorder writes) as a plain MP4 with a full index,
 * so every player shows the duration and can seek. The audio and video are copied, not re-encoded.
 *   node tools/remux-mp4.js video/VoltArk-Atlas-video.mp4 [out.mp4]
 */
'use strict';
const fs = require('fs');

const src = process.argv[2];
const dst = process.argv[3] || src.replace(/\.mp4$/, '') + '-indexed.mp4';
const b = fs.readFileSync(src);

function boxes(start, end) {
  const out = []; let o = start;
  while (o + 8 <= end) {
    let sz = b.readUInt32BE(o); const t = b.toString('latin1', o + 4, o + 8); let h = 8;
    if (sz === 1) { sz = Number(b.readBigUInt64BE(o + 8)); h = 16; } else if (sz === 0) sz = end - o;
    if (sz < h) break;
    out.push({ t, o, sz, h, body: o + h, end: o + sz }); o += sz;
  }
  return out;
}
const kid = (box, t) => boxes(box.body, box.end).find((x) => x.t === t);
const full = (box) => box.body + 4; // after version and flags

const top = boxes(0, b.length);
const moov = top.find((x) => x.t === 'moov');
if (!moov) throw new Error('no moov box');
const mvhd = kid(moov, 'mvhd');
const movieScale = b.readUInt32BE(b[mvhd.body] === 1 ? mvhd.body + 20 : mvhd.body + 12);

// tracks and their fragment defaults
const tracks = new Map();
for (const trak of boxes(moov.body, moov.end).filter((x) => x.t === 'trak')) {
  const tkhd = kid(trak, 'tkhd'), mdia = kid(trak, 'mdia'), mdhd = kid(mdia, 'mdhd'), hdlr = kid(mdia, 'hdlr'), minf = kid(mdia, 'minf'), stbl = kid(minf, 'stbl');
  const id = b.readUInt32BE(b[tkhd.body] === 1 ? tkhd.body + 20 : tkhd.body + 12);
  const scale = b.readUInt32BE(b[mdhd.body] === 1 ? mdhd.body + 20 : mdhd.body + 12);
  const handler = b.toString('latin1', hdlr.body + 8, hdlr.body + 12);
  tracks.set(id, { id, trak, tkhd, mdhd, hdlr, minf, stsd: kid(stbl, 'stsd'), scale, handler, samples: [], defDur: 0, defSize: 0, defFlags: 0 });
}
const mvex = kid(moov, 'mvex');
if (mvex) for (const trex of boxes(mvex.body, mvex.end).filter((x) => x.t === 'trex')) {
  const p = full(trex), T = tracks.get(b.readUInt32BE(p));
  if (T) { T.defDur = b.readUInt32BE(p + 8); T.defSize = b.readUInt32BE(p + 12); T.defFlags = b.readUInt32BE(p + 16); }
}

// every sample of every fragment, in file order
const order = [];
for (const moof of top.filter((x) => x.t === 'moof')) {
  for (const traf of boxes(moof.body, moof.end).filter((x) => x.t === 'traf')) {
    const tfhd = kid(traf, 'tfhd'); const fl = b.readUInt32BE(tfhd.body) & 0xffffff;
    let p = full(tfhd); const T = tracks.get(b.readUInt32BE(p)); p += 4;
    let base = fl & 0x20000 ? moof.o : moof.o, dur = T.defDur, size = T.defSize, flags = T.defFlags;
    if (fl & 0x1) { base = Number(b.readBigUInt64BE(p)); p += 8; }
    if (fl & 0x2) p += 4;
    if (fl & 0x8) { dur = b.readUInt32BE(p); p += 4; }
    if (fl & 0x10) { size = b.readUInt32BE(p); p += 4; }
    if (fl & 0x20) { flags = b.readUInt32BE(p); p += 4; }
    let next = null;
    for (const trun of boxes(traf.body, traf.end).filter((x) => x.t === 'trun')) {
      const version = b[trun.body], f2 = b.readUInt32BE(trun.body) & 0xffffff;
      let q = full(trun); const n = b.readUInt32BE(q); q += 4;
      let off = next === null ? base : next;
      if (f2 & 0x1) { off = base + b.readInt32BE(q); q += 4; }
      let first = null; if (f2 & 0x4) { first = b.readUInt32BE(q); q += 4; }
      for (let i = 0; i < n; i++) {
        const s = { dur, size, flags: i === 0 && first !== null ? first : flags, cto: 0 };
        if (f2 & 0x100) { s.dur = b.readUInt32BE(q); q += 4; }
        if (f2 & 0x200) { s.size = b.readUInt32BE(q); q += 4; }
        if (f2 & 0x400) { s.flags = b.readUInt32BE(q); q += 4; }
        if (f2 & 0x800) { s.cto = version ? b.readInt32BE(q) : b.readUInt32BE(q); q += 4; }
        s.off = off; off += s.size;
        T.samples.push(s); order.push(s);
      }
      next = off;
    }
  }
}

// ---------- writing ----------
const u32 = (v) => { const x = Buffer.alloc(4); x.writeUInt32BE(v >>> 0); return x; };
const i32 = (v) => { const x = Buffer.alloc(4); x.writeInt32BE(v); return x; };
const u64 = (v) => { const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(v)); return x; };
const box = (t, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(t, 'latin1'), body]); };
const fbox = (t, version, flags, ...parts) => box(t, u32((version << 24) | flags), ...parts);
const copy = (x) => b.subarray(x.o, x.end);
// a copy of a full box with its duration field set (version 0 or 1 layouts)
function withDuration(x, value, at0, at1) {
  const c = Buffer.from(copy(x)); const v = c[x.h];
  if (v === 1) c.writeBigUInt64BE(BigInt(value), x.h + at1); else c.writeUInt32BE(value >>> 0, x.h + at0);
  return c;
}

function stbl(T, chunkOffsets) {
  const S = T.samples;
  const stts = []; for (const s of S) { const l = stts[stts.length - 1]; if (l && l[1] === s.dur) l[0]++; else stts.push([1, s.dur]); }
  const anyCto = S.some((s) => s.cto !== 0), negCto = S.some((s) => s.cto < 0);
  const ctts = []; for (const s of S) { const l = ctts[ctts.length - 1]; if (l && l[1] === s.cto) l[0]++; else ctts.push([1, s.cto]); }
  const sync = []; S.forEach((s, i) => { if (!((s.flags >>> 16) & 1)) sync.push(i + 1); });
  const parts = [copy(T.stsd),
    fbox('stts', 0, 0, u32(stts.length), ...stts.flatMap(([n, d]) => [u32(n), u32(d)]))];
  if (anyCto) parts.push(fbox('ctts', negCto ? 1 : 0, 0, u32(ctts.length), ...ctts.flatMap(([n, c]) => [u32(n), negCto ? i32(c) : u32(c)])));
  if (T.handler === 'vide' && sync.length < S.length) parts.push(fbox('stss', 0, 0, u32(sync.length), ...sync.map(u32)));
  parts.push(fbox('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)));
  parts.push(fbox('stsz', 0, 0, u32(0), u32(S.length), ...S.map((s) => u32(s.size))));
  parts.push(fbox('co64', 0, 0, u32(S.length), ...chunkOffsets.map(u64)));
  return box('stbl', ...parts);
}

function buildMoov(mdatDataStart) {
  // new offsets: samples are laid out in the original file order
  let pos = mdatDataStart; const newOff = new Map();
  for (const s of order) { newOff.set(s, pos); pos += s.size; }
  let movieDur = 0; const traks = [];
  for (const T of tracks.values()) {
    const mediaDur = T.samples.reduce((a, s) => a + s.dur, 0);
    const trackDur = Math.round(mediaDur * movieScale / T.scale); movieDur = Math.max(movieDur, trackDur);
    const minfKids = boxes(T.minf.body, T.minf.end).filter((x) => x.t !== 'stbl').map(copy);
    const minf = box('minf', ...minfKids, stbl(T, T.samples.map((s) => newOff.get(s))));
    const mdia = box('mdia', withDuration(T.mdhd, mediaDur, 16, 24), copy(T.hdlr), minf);
    traks.push(box('trak', withDuration(T.tkhd, trackDur, 20, 28), mdia));
  }
  return box('moov', withDuration(mvhd, movieDur, 16, 24), ...traks);
}

const ftyp = box('ftyp', Buffer.from('isom', 'latin1'), u32(512), Buffer.from('isomiso2avc1mp41', 'latin1'));
const dataLen = order.reduce((a, s) => a + s.size, 0);
const mdatHead = Buffer.concat([u32(1), Buffer.from('mdat', 'latin1'), u64(dataLen + 16)]);
const moovSize = buildMoov(0).length; // offsets are fixed-width, so the size does not depend on them
const finalMoov = buildMoov(ftyp.length + moovSize + mdatHead.length);
const fd = fs.openSync(dst, 'w');
fs.writeSync(fd, ftyp); fs.writeSync(fd, finalMoov); fs.writeSync(fd, mdatHead);
for (const s of order) fs.writeSync(fd, b, s.off, s.size);
fs.closeSync(fd);
for (const T of tracks.values()) console.log(`${T.handler} track ${T.id}: ${T.samples.length} samples, ${(T.samples.reduce((a, s) => a + s.dur, 0) / T.scale).toFixed(2)} s`);
console.log(`wrote ${dst} (${(fs.statSync(dst).size / 1e6).toFixed(1)} MB)`);
