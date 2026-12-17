import { exportRecords } from "../services/record-export.service.js";

function csvCell(value) {
  const cell = value instanceof Date ? value.toISOString() : String(value ?? "");
  const safe = /^[\s\p{Cc}\p{Cf}]*[=+@-]|^[\t\r\n]/u.test(cell) ? "'" + cell : cell;
  return '"' + safe.replaceAll('"', '""') + '"';
}
const csvLine = (cells) => cells.map(csvCell).join(",") + "\r\n";

export async function sendCsv(req, res, datasetDesk) {
  const { headers, rows, columns } = await exportRecords(req.user, datasetDesk, req.validatedQuery);
  res.type("text/csv").attachment(`${req.validatedQuery.dataset}.csv`);
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.write(csvLine(headers));
  for (const row of rows) res.write(csvLine(columns(row)));
  res.end();
}
