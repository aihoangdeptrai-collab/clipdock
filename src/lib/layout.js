// Justified rows: every tile in a row shares one height, and the row fills the width.
// ratios: width/height of each tile's art. Returns rows of { i, w, h } and the row height.
export function justify(ratios, width, { target = 220, gap = 28, max = 1.3 } = {}) {
  const rows = [];
  let cur = [],
    sum = 0;
  const flush = (last) => {
    if (!cur.length) return;
    const room = width - gap * (cur.length - 1);
    let h = room / sum;
    if (last || h > target * max) h = Math.min(h, target);
    rows.push({ h, items: cur.map((i) => ({ i, w: ratios[i] * h, h })) });
    cur = [];
    sum = 0;
  };
  for (let i = 0; i < ratios.length; i++) {
    cur.push(i);
    sum += ratios[i];
    if (sum * target + gap * (cur.length - 1) >= width) flush(false);
  }
  flush(true);
  return rows;
}
