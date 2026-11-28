// Fast drop-in for makefun-diff 1.0.0 (make.fun's own line diff).
//
// Same answer, faster: the reference builds a linked list of path objects
// per diagonal per edit (jsdiff-style addToPath/extractCommon). This module
// runs Myers's greedy search over flat Int32Array V-vectors with a full
// trace and backtracks the script. The search rule is the reference's,
// exactly:
//   - common prefix, then common suffix of what is left, are kept;
//   - for d = 0, 1, 2, ... and each diagonal k = x - y from -d to d step 2,
//     the furthest point is one old line past the (d-1)-point on k-1
//     (a deletion) or one new line past the (d-1)-point on k+1 (an
//     insertion), whichever lies further into the old text, the deletion
//     when both reach the same point; a move past either text's end is
//     no candidate; no edge diagonal is pruned;
//   - from that point the path follows every run of equal lines as far
//     as it goes; the first path to reach both ends is the script.
// The patch is then built by the reference's own hunk rule (3 kept lines
// of context, runs at most 6 kept lines apart share a hunk, deletions
// before insertions in each run, "%" after a line with no newline).
//
// No state is kept between calls: everything is built inside run().

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;
const FORMAT = 'makefun-diff/1';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const lines = [];
  let s = 0;
  for (;;) {
    const i = text.indexOf('\n', s);
    if (i < 0) break;
    lines.push(text.slice(s, i + 1));
    s = i + 1;
  }
  if (s < text.length) lines.push(text.slice(s));
  return lines;
}

/**
 * The runs of the edit script of the middle region (a[ao .. ao+an), b[bo .. bo+bm)):
 * [{ kind, count }], in order.
 *
 * trace[d] is an Int32Array(2d+1): trace[d][k + d] is the old-lines consumed
 * (x) by the furthest path of d edits on diagonal k after its snake, plus
 * one (0 when no path reaches that diagonal).
 */
function editRuns(a, ao, an, b, bo, bm) {
  const trace = [];
  let x = 0;
  let y = 0;
  while (x < an && y < bm && a[ao + x] === b[bo + y]) { x++; y++; }
  const v0 = new Int32Array(1);
  v0[0] = x + 1;
  trace.push(v0);
  let D = 0;
  let done = x === an && y === bm;
  for (let d = 1; d <= an + bm && !done; d++) {
    const prev = trace[d - 1];
    const cur = new Int32Array(2 * d + 1);
    // The insertion source of diagonal k is prev[k + d]; the deletion
    // source of diagonal k + 2 is the same slot, so it is carried over.
    let sInsPrev = 0;
    for (let k = -d; k <= d; k += 2) {
      const sDel = k === -d ? 0 : sInsPrev;
      const sIns = k === d ? 0 : prev[k + d];
      sInsPrev = sIns;
      const canDel = sDel > 0 && sDel - 1 < an;
      const canIns = sIns > 0 && sIns - 1 - (k + 1) < bm;
      if (!canDel && !canIns) continue;
      // The deletion's point is sDel old lines in, the insertion's is
      // sIns - 1; the deletion wins ties (sDel + 1 >= sIns).
      let xx;
      if (canDel && (!canIns || sDel + 1 >= sIns)) xx = sDel;
      else xx = sIns - 1;
      let yy = xx - k;
      while (xx < an && yy < bm && a[ao + xx] === b[bo + yy]) { xx++; yy++; }
      cur[k + d] = xx + 1;
      if (xx === an && yy === bm) { D = d; done = true; break; }
    }
    trace.push(cur);
  }
  if (!done) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack the script from (D, k = an - bm), re-deciding each step
  // from the stored trace with the same rule as the forward pass.
  const rev = [];
  let k = an - bm;
  x = trace[D][k + D] - 1;
  for (let d = D; d >= 1; d--) {
    const prev = trace[d - 1];
    const sDel = k === -d ? 0 : prev[k + d - 2];
    const sIns = k === d ? 0 : prev[k + d];
    const canDel = sDel > 0 && sDel - 1 < an;
    const canIns = sIns > 0 && sIns - 1 - (k + 1) < bm;
    let del;
    let xPre;
    let prevK;
    if (canDel && (!canIns || sDel + 1 >= sIns)) {
      del = true; xPre = sDel; prevK = k - 1;
    } else {
      del = false; xPre = sIns - 1; prevK = k + 1;
    }
    const keep = x - xPre;
    if (keep > 0) rev.push({ kind: KEEP, count: keep });
    rev.push({ kind: del ? DELETE : INSERT, count: 1 });
    x = del ? sDel - 1 : sIns - 1;
    k = prevK;
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  rev.reverse();
  // Merge adjacent runs of one kind (the reference's addToPath does this).
  const runs = [];
  for (const r of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a, prefix, n - prefix - suffix, b, prefix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [FORMAT + ' old=' + n + ' new=' + m + ' hunks=' + hunks.length + ' deleted=' + deleted + ' inserted=' + inserted + '\n'];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push('@ ' + (oldStart + 1) + ' ' + (oldEnd - oldStart) + ' ' + (newStart + 1) + ' ' + (newEnd - newStart) + '\n');
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
