// Этот модуль загружается только по кнопке. Данные не покидают браузер.
import "./vendor/jspdf-4.2.1.min.js";

async function fontData(weight) {
  const url = new URL("./fonts/golos-" + weight + ".ttf", import.meta.url);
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
  const fonts = await Promise.all([fontData(400), fontData(700)]);
  const doc = new window.jspdf.jsPDF({
    format: "a4", unit: "pt", compress: true, putOnlyUsedFonts: true, precision: 3
  });
  const title = "Рейтинг кружка" + (rating.date ? " — " + rating.date : "");
  doc.setProperties({ title });
  ["normal", "bold"].forEach((style, i) => {
    const file = "Golos-" + style + ".ttf";
    doc.addFileToVFS(file, fonts[i]);
    doc.addFont(file, "Golos", style);
  });

  // Все координаты в пунктах. У более длинного списка уменьшаются и шаг,
  // и кегль. Под итог всегда зарезервирована отдельная строка.
  const page = doc.internal.pageSize;
  const left = 32, right = page.getWidth() - left;
  const top = 105, bottom = page.getHeight() - 34;
  const step = Math.min(24, (bottom - top) / (rating.rows.length + 1.25));
  const size = Math.min(11.5, step * 0.58);
  const nameX = left + 42;
  const columns = [right - 162, right - 83, right - 8];
  const ink = 24, grey = 82;

  function text(value, x, y, pt, bold, align = "left", color = ink, maxWidth = Infinity) {
    doc.setFont("Golos", bold ? "bold" : "normal").setFontSize(pt).setTextColor(color);
    const width = doc.getTextWidth(value);
    if (width > maxWidth) doc.setFontSize(pt * maxWidth / width);
    doc.text(value, x, y, { align });
    return Math.min(width, maxWidth);
  }

  function rule(y, width, shade) {
    doc.setDrawColor(shade).setLineWidth(width).line(left, y, right, y);
  }

  function values(items, y, total) {
    items.forEach((value, i) => {
      text(value, columns[i], y, size, total || i === 0, "right",
        total || i === 0 ? ink : grey, 70);
    });
  }

  text("Полный рейтинг", left, 48, 23, true);
  text(rating.subtitle || "Математический кружок", left, 66, 10.5, false, "left", grey, 330);
  text(rating.series, right, 47, 12, true, "right");
  text(rating.date, right, 66, 10.5, false, "right", grey);

  doc.setFillColor(ink).rect(left, top - 24, right - left, 24, "F");
  text("№", left + 26, top - 8, 10, true, "right", 255);
  text("Ученик", nameX, top - 8, 10, true, "left", 255);
  ["Очки", "Задачи", "Ср. балл"].forEach((label, i) => {
    text(label, columns[i], top - 8, 10, true, "right", 255);
  });

  rating.rows.forEach((row, i) => {
    const y = top + i * step;
    const baseline = y + step / 2 + size * 0.35;
    if (i % 2) doc.setFillColor(246).rect(left, y, right - left, step, "F");
    if (i && i % 5 === 0) rule(y, 0.5, 177);
    text(row.rank, left + 26, baseline, size, i < 3, "right", i < 3 ? ink : grey);
    const width = text(row.name, nameX, baseline, size, false, "left", ink,
      columns[0] - nameX - 94);
    // Те же два знака, что в строке рейтинга на сайте.
    let x = nameX + width + 5;
    const mid = y + step / 2;
    const u = size / 10;
    doc.setFillColor(ink);
    if (row.admin) {
      doc.lines([[4, 4], [-4, 4], [-4, -4]], x + 4 * u, mid - 4 * u, [u, u], "F", true);
      x += 11 * u;
    }
    if (row.crown) {
      doc.lines([[3, 3], [2, -4], [2, 4], [3, -3], [-1, 7], [-8, 0]],
        x, mid - 3 * u, [u, u], "F", true);
    }
    values(row.values, baseline, false);
  });

  const end = top + rating.rows.length * step;
  rule(end, 1.3, ink);
  const totalY = end + step * 0.64 + size * 0.35;
  text("Всего", nameX, totalY, size, true);
  values(rating.total, totalY, true);
  doc.save(title + ".pdf");
}
