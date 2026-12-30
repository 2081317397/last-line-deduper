// Last-Line Deduper: keep each distinct line once, at its last occurrence,
// in order of last occurrence. Lines are compared byte-exactly; only LF
// separates lines, so a BOM and any trailing blanks survive untouched.
//
// The bytes are walked from the end backwards: the first time a line is met
// from behind is its last occurrence. An open-addressing table holds the
// lines met so far (as offsets into the buffer); a hash only picks the
// slot, and lines are always compared by all their bytes, so hash
// collisions between different lines cost probes, never correctness.
// Kept lines are copied together in place at the end of the buffer: the
// table points at the kept copy, which later copies never overwrite
// (they land to its left), and the answer is the buffer's tail.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const name = readdirSync(inputDir)[0];
const id = name.endsWith(".in") ? name.slice(0, -3) : name;
const buf = readFileSync(inputDir + "/" + name);
const n = buf.length;

let cap = 1024;
while (cap < n / 8) cap <<= 1;
let table = new Int32Array(cap); // kept line offset + 1; 0 = empty slot
let mask = cap - 1;
let shift = 32 - Math.log2(cap); // slot = hash >>> shift (high bits)
let limit = cap - (cap >> 2) - (cap >> 5); // grow past ~72% load
let count = 0;

let write = n; // kept output occupies buf[write..n)
let e = n - 1; // index of the LF ending the current line
while (e >= 0) {
  // Scan back to the previous LF, hashing the line's bytes on the way.
  // The multiply spreads even a two-byte line over the whole table.
  let h = 0;
  let s = e - 1;
  while (s >= 0 && buf[s] !== 10) {
    h = Math.imul(h ^ buf[s], 2654435761);
    s--;
  }
  s++; // line is buf[s..e), length len
  const len = e - s;

  let slot = h >>> shift;
  let dup = false;
  for (;;) {
    const stored = table[slot];
    if (stored === 0) break;
    const p = stored - 1;
    // Same length iff the stored line's LF sits at p + len (a shorter
    // stored line puts its LF inside the compared range, a longer one
    // has a non-LF there); then compare every byte.
    if (buf[p + len] === 10) {
      let j = 0;
      while (j < len && buf[s + j] === buf[p + j]) j++;
      if (j === len) {
        dup = true;
        break;
      }
    }
    slot = (slot + 1) & mask;
  }

  if (!dup) {
    write -= len + 1;
    if (write !== s) {
      if (len < 32) {
        buf[write + len] = 10;
        for (let j = len - 1; j >= 0; j--) buf[write + j] = buf[s + j];
      } else {
        buf.copyWithin(write, s, e + 1);
      }
    }
    table[slot] = write + 1;
    if (++count > limit) {
      // More distinct lines than the size guess allowed: double the
      // table and rehash the kept lines (rare; keeps probing short and
      // guarantees the probe loop always finds an empty slot).
      const old = table;
      cap <<= 1;
      mask = cap - 1;
      shift--;
      limit = cap - (cap >> 2) - (cap >> 5);
      table = new Int32Array(cap);
      for (let i = 0; i < old.length; i++) {
        const v = old[i];
        if (v === 0) continue;
        const p = v - 1;
        let e2 = p;
        while (buf[e2] !== 10) e2++;
        let hh = 0;
        for (let i2 = e2 - 1; i2 >= p; i2--) {
          hh = Math.imul(hh ^ buf[i2], 2654435761);
        }
        let sl = hh >>> shift;
        while (table[sl] !== 0) sl = (sl + 1) & mask;
        table[sl] = v;
      }
    }
  }
  e = s - 1;
}

writeFileSync(outputDir + "/" + id + ".out", buf.subarray(write, n));
