// Where the dice land on the table. Pure geometry, no DOM, so it can be unit-tested.
//
// Every die owns a box: the die, the selection marker under it and a name tag under that. The box is
// reserved for every die, selected or not, so selecting one never makes its tag cover a neighbour.
// Boxes never overlap. If the table is too small, the tags get narrower, then lose their row.

// Label presets for big, middle and small dice. The die size itself comes from tableDiceSize().
export const SCATTER_SIZES = {
  phone: { die: 52, labelW: 92, labelH: 16 },
  landscape: { die: 44, labelW: 84, labelH: 15 },
  desktop: { die: 72, labelW: 120, labelH: 18 },
};

// Die sizes to pick from, biggest first. One label preset per step keeps a name tag readable.
const TABLE_DICE = [72, 64, 58, 52, 48, 44, 40, 36];

export const MARKER_H = 10; // the selection marker under a selected die
const GAP = 10; // between boxes; also covers the up-to-12° tilt of a die
const ATTEMPTS = 200;

// Box geometry for one die: die top-left (x, y) maps to box left = x + offsetX, top = y.
export function boxFor(die, labelW, labelH) {
  const w = Math.max(die, labelW);
  return { w, h: die + MARKER_H + labelH, offsetX: (die - w) / 2 };
}

// The narrowest tag that still reads well.
const narrowTag = (size) => Math.max(size.die, Math.round(size.labelW * 0.75));

const padFor = (die) => Math.round(die * 0.15);

function gridOf(areaW, areaH, box, pad) {
  return {
    cols: Math.floor((areaW - 2 * pad + GAP) / (box.w + GAP)),
    rows: Math.floor((areaH - 2 * pad + GAP) / (box.h + GAP)),
  };
}

/**
 * The biggest dice whose full set fits this table with name tags, so any screen gets dice that are easy
 * to tap. Sized for at least six dice: the ones left after a hold do not grow in the middle of a turn.
 */
export function tableDiceSize(areaW, areaH, count) {
  const n = Math.max(6, count || 0);
  const sizes = TABLE_DICE.map((die) => {
    const s = SCATTER_SIZES;
    const preset = die >= s.desktop.die ? s.desktop : die >= s.phone.die ? s.phone : s.landscape;
    return { die, labelW: preset.labelW, labelH: preset.labelH };
  });
  // Narrow tags are fine, a missing row of tags is not: drop it only when even the smallest dice need that.
  for (const tags of [true, false]) {
    for (const size of sizes) {
      const box = boxFor(size.die, tags ? narrowTag(size) : 0, tags ? size.labelH : 0);
      const grid = gridOf(areaW, areaH, box, padFor(size.die));
      if (grid.cols > 0 && grid.rows > 0 && grid.cols * grid.rows >= n) return size;
    }
  }
  return sizes[sizes.length - 1];
}

function overlaps(a, b, box) {
  return Math.abs(a.x - b.x) < box.w + GAP && Math.abs(a.y - b.y) < box.h + GAP;
}

function tryRandom(count, areaW, areaH, die, box, pad) {
  const minX = pad - box.offsetX;
  const maxX = areaW - pad - box.w - box.offsetX;
  const minY = pad;
  const maxY = areaH - pad - box.h;
  if (maxX < minX || maxY < minY) return null;
  const out = [];
  for (let i = 0; i < count; i++) {
    let placed = null;
    for (let attempt = 0; attempt < ATTEMPTS && !placed; attempt++) {
      const p = { x: minX + Math.random() * (maxX - minX), y: minY + Math.random() * (maxY - minY) };
      if (out.every((q) => !overlaps(p, q, box))) placed = p;
    }
    if (!placed) return null;
    out.push(placed);
  }
  return out;
}

// Random cells of a grid, jittered inside their cell: always succeeds when the grid has room.
function tryGrid(count, areaW, areaH, box, pad) {
  const cellW = box.w + GAP;
  const cellH = box.h + GAP;
  const { cols, rows } = gridOf(areaW, areaH, box, pad);
  if (cols < 1 || rows < 1 || cols * rows < count) return null;
  const usedCols = Math.min(cols, count);
  const usedRows = Math.ceil(count / usedCols);
  const slackX = (areaW - 2 * pad - usedCols * cellW + GAP) / usedCols;
  const slackY = (areaH - 2 * pad - usedRows * cellH + GAP) / usedRows;
  const cells = [];
  for (let r = 0; r < usedRows; r++) for (let c = 0; c < usedCols; c++) cells.push({ r, c });
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = cells[i]; cells[i] = cells[j]; cells[j] = t;
  }
  return cells.slice(0, count).map(({ r, c }) => ({
    x: pad + c * (cellW + slackX) + Math.random() * slackX - box.offsetX,
    y: pad + r * (cellH + slackY) + Math.random() * slackY,
  }));
}

// Can a scatter made for another table size stay as it is? Yes if the dice keep their size, the tags are
// wide enough and every box is still inside, so a small change (a phone's address bar hiding) does not
// make the dice jump.
export function scatterFits(scatter, areaW, areaH, size) {
  if (scatter.die !== size.die || scatter.labelH !== size.labelH || scatter.labelW < narrowTag(size)) return false;
  const box = boxFor(size.die, scatter.labelW, scatter.labelH);
  return scatter.positions.every((p) => {
    const left = p.x + box.offsetX;
    return left >= 0 && p.y >= 0 && left + box.w <= areaW && p.y + box.h <= areaH;
  });
}

/**
 * Returns { positions: [{x, y, rot}], die, labelW, labelH }: die top-left corners and the tag size that fits.
 * labelH 0 means there is no room for tags under the dice.
 */
export function scatterPositions(count, areaW, areaH, size) {
  const die = size.die;
  const pad = padFor(die);
  const tries = [
    [size.labelW, size.labelH],
    [narrowTag(size), size.labelH],
    [die, size.labelH],
    [die, 0],
  ];
  for (const [labelW, labelH] of tries) {
    const box = boxFor(die, labelW, labelH);
    const pos = tryRandom(count, areaW, areaH, die, box, pad) || tryGrid(count, areaW, areaH, box, pad);
    if (pos) return { positions: pos.map((p) => ({ x: p.x, y: p.y, rot: (Math.random() - 0.5) * 24 })), die, labelW, labelH };
  }
  // A table this small cannot hold the dice apart: line them up and let them touch.
  const step = Math.max(0, (areaW - die) / Math.max(1, count - 1));
  const positions = [];
  for (let i = 0; i < count; i++) positions.push({ x: Math.min(i * step, areaW - die), y: Math.max(0, (areaH - die) / 2), rot: 0 });
  return { positions, die, labelW: die, labelH: 0 };
}
