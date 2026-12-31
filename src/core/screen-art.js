/* Drawings for the interface, made once each: map contour lines and ice at the edges of the screen. */

/* The same numbers every time, so a drawing never changes between visits. */
function randomFrom(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/* Contour lines of an imagined ridge, as on a map sheet. Every fifth line is stronger. */
export function drawContours(canvas, { cell = 10, levels = 22 } = {}) {
  const g = canvas.getContext('2d');
  const cols = Math.ceil(canvas.width / cell) + 1;
  const rows = Math.ceil(canvas.height / cell) + 1;
  const height = (x, y) => {
    const u = x * 0.055 + Math.sin(y * 0.047) * 1.2;
    const v = y * 0.062 + Math.sin(x * 0.036 + 1.7) * 1.4;
    return Math.sin(u) * Math.cos(v * 0.8) + 0.55 * Math.sin(u * 1.9 + 2.1) * Math.sin(v * 1.6 + 0.6) + 0.22 * Math.sin(u * 4.1 - v * 3.3);
  };
  const h = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) h[y * cols + x] = height(x, y);

  for (let n = 0; n < levels; n++) {
    const level = -1.55 + (3.1 * n) / levels;
    g.beginPath();
    for (let y = 0; y < rows - 1; y++) {
      for (let x = 0; x < cols - 1; x++) {
        const a = h[y * cols + x] - level;
        const b = h[y * cols + x + 1] - level;
        const c = h[(y + 1) * cols + x + 1] - level;
        const d = h[(y + 1) * cols + x] - level;
        // Where the line crosses each side of this square, going round it
        const cross = [];
        if (a * b < 0) cross.push(x + a / (a - b), y);
        if (b * c < 0) cross.push(x + 1, y + b / (b - c));
        if (c * d < 0) cross.push(x + d / (d - c), y + 1);
        if (d * a < 0) cross.push(x, y + a / (a - d));
        for (let i = 0; i + 3 < cross.length; i += 4) {
          g.moveTo(cross[i] * cell, cross[i + 1] * cell);
          g.lineTo(cross[i + 2] * cell, cross[i + 3] * cell);
        }
      }
    }
    g.lineWidth = n % 5 ? 1 : 1.6;
    g.strokeStyle = n % 5 ? 'rgba(214, 226, 230, 0.13)' : 'rgba(214, 226, 230, 0.26)';
    g.stroke();
  }
}

/* Ice needles growing in from the edges, over a pale rim. */
export function drawFrost(canvas) {
  const g = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const random = randomFrom(4711);
  const rim = g.createRadialGradient(w / 2, h / 2, h * 0.52, w / 2, h / 2, w * 0.62);
  rim.addColorStop(0, 'rgba(206, 226, 240, 0)');
  rim.addColorStop(0.62, 'rgba(206, 226, 240, 0.22)');
  rim.addColorStop(1, 'rgba(226, 238, 247, 0.72)');
  g.fillStyle = rim;
  g.fillRect(0, 0, w, h);

  const needle = (x, y, angle, length, width, depth) => {
    const ex = x + Math.cos(angle) * length;
    const ey = y + Math.sin(angle) * length;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(ex, ey);
    g.stroke();
    if (!depth) return;
    const twigs = 4 + Math.floor(random() * 4);
    for (let i = 1; i <= twigs; i++) {
      const at = (i + random() * 0.5) / (twigs + 1);
      const side = i % 2 ? 1 : -1;
      needle(x + (ex - x) * at, y + (ey - y) * at, angle + side * (0.85 + random() * 0.35), length * (1 - at) * 0.5, width * 0.6, depth - 1);
    }
  };
  for (let i = 0; i < 190; i++) {
    // A point on the border, more of them near the corners, growing roughly towards the middle
    const along = random() < 0.5 ? random() ** 2 * 0.5 : 1 - random() ** 2 * 0.5;
    const onSide = random() < 0.42;
    const x = onSide ? (random() < 0.5 ? 0 : w) : along * w;
    const y = onSide ? along * h : (random() < 0.5 ? 0 : h);
    const corner = Math.abs(x / w - 0.5) + Math.abs(y / h - 0.5);
    const inward = Math.atan2(h / 2 - y, w / 2 - x) + (random() - 0.5) * 1.3;
    g.strokeStyle = `rgba(236, 245, 252, ${(0.16 + random() * 0.26).toFixed(2)})`;
    needle(x, y, inward, h * (0.05 + random() * 0.15) * (0.4 + corner), 1.5, 2);
  }
}
