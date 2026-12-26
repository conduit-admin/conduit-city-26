// Этот модуль загружается только по кнопке. Данные не покидают браузер.
import "./vendor/jspdf-4.2.1.min.js";

async function fontData(weight) {
  const url = new URL("./fonts/golos-" + weight + ".ttf?v=tnum", import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error("Golos " + weight + ": " + response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return binary;
}

export async function downloadRating(rating) {
  const weights = [400, 500, 560, 600, 620, 700];
  const fonts = await Promise.all(weights.map(fontData));
  const doc = new window.jspdf.jsPDF({
    format: "a4", unit: "pt", compress: true, putOnlyUsedFonts: true, precision: 3
  });
  const title = "Рейтинг кружка" + (rating.date ? " — " + rating.date : "");
  doc.setProperties({ title });
  weights.forEach((weight, i) => {
    const file = "Golos-" + weight + ".ttf";
    doc.addFileToVFS(file, fonts[i]);
    doc.addFont(file, "Golos" + weight, "normal");
  });

  // Размеры настольной table.data в CSS-пикселях. Ширину подбираем под A4,
  // как при растягивании окна: меняется только ширина столбца с именами.
  const ink = "#141118", muted = "#756e80", secondary = "#3d3846";
  const violet = "#a593dc", axis = "#cbc8cf";
  const head = 2 + 10 * 2 + 11.5 * 1.45 + 1;
  const step = 9 * 2 + 19 * 1.45;
  const end = head + 1 + rating.rows.length * step + 1;
  const height = end + 1 + step + 2;
  const page = doc.internal.pageSize;
  const margin = 20;
  const scale = Math.min((page.getHeight() - 2 * margin) / height,
    (page.getWidth() - 2 * margin) / 760);
  const width = (page.getWidth() - 2 * margin) / scale;
  const x = px => margin + px * scale;
  const y = px => margin + px * scale;
  const nameX = 2 + 54 + 12;
  const nameWidth = width - 4 - 54 - 74 - 66 - 82;
  const right = width - 2 - 12;
  const columns = [right - 82 - 66, right - 82, right];

  function text(value, pos, mid, size, weight, color, left = false, tracking = 0, limit = Infinity) {
    doc.setFont("Golos" + weight, "normal").setFontSize(size * scale).setCharSpace(0);
    const length = doc.getTextWidth(value) / scale + value.length * tracking;
    if (length > limit) size *= limit / length;
    const span = Math.min(length, limit);
    doc.setTextColor(color).setFontSize(size * scale).setCharSpace(tracking * scale);
    doc.text(value, x(left ? pos : pos - span), y(mid + size * 0.35));
    return span;
  }

  function values(items, mid, first, total) {
    const score = first ? violet : total ? secondary : ink;
    const other = first ? violet : total ? secondary : muted;
    text(items[0], columns[0], mid, 19, total ? 560 : 620, score, false, -0.38, 64);
    text(items[1], columns[1], mid, 15, total ? 560 : 400, other);
    text(items[2], columns[2], mid, 15, total ? 560 : 400, other);
  }

  // Контуры из --owner-icon и --crown-icon, в системе координат 24 × 24.
  function badge(points, start, mid, size) {
    const unit = size * scale / 24;
    doc.setFillColor(violet);
    doc.lines(points.slice(1), x(start) + points[0][0] * unit,
      y(mid) + (points[0][1] - 12) * unit, [unit, unit], "F", true);
  }

  doc.setDrawColor(ink).setLineWidth(2 * scale);
  doc.roundedRect(x(1), y(1), (width - 2) * scale, (height - 2) * scale,
    13 * scale, 13 * scale);
  for (const line of [head, end]) doc.line(x(2), y(line), x(width - 2), y(line));
  const rankX = nameX - 24;
  const positions = [rankX, nameX, ...columns];
  ["№", "УЧЕНИК", "ОЧКИ", "ЗАДАЧИ", "СР. БАЛЛ"].forEach((label, i) => {
    text(label, positions[i], (head + 1) / 2, 11.5, 600, muted, i === 1, 0.575);
  });

  rating.rows.forEach((row, i) => {
    const mid = head + 1 + (i + 0.5) * step;
    text(row.rank, rankX, mid, 13, 700, i === 0 ? violet : i < 3 ? ink : muted);
    const span = text(row.name, nameX, mid, 15, 500, ink, true, 0, nameWidth - 60);
    const start = nameX + span + 5;
    if (row.admin) badge([[12, 2], [10, 10], [-10, 10], [-10, -10]], start, mid, 11.7);
    if (row.crown) badge([[2.5, 19], [-1, -13], [6, 5.5], [4.5, -8], [4.5, 8],
      [6, -5.5], [-1, 13]], start + (row.admin ? 16.7 : 0), mid, 15.75);
    if (row.bar) {
      const length = Math.min(nameWidth - 12, nameWidth * row.bar / 100);
      doc.setFillColor(i === 0 ? violet : axis);
      doc.roundedRect(x(nameX), y(mid + step / 2 - 7), length * scale, 3 * scale,
        1.5 * scale, 1.5 * scale, "F");
    }
    values(row.values, mid, i === 0, false);
  });

  const last = end + 1 + step / 2;
  text("Всего", nameX, last, 17, 700, ink, true);
  values(rating.total, last, false, true);
  doc.save(title + ".pdf");
}
