const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { escapeCsvCell } = require('../utils/helpers');

function sendCsv(res, filename, columns, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);

  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((c) => {
      const val = typeof c.value === 'function' ? c.value(row) : row[c.key];
      return escapeCsvCell(val);
    }).join(',')
  );

  res.send('\uFEFF' + [headerLine, ...dataLines].join('\r\n'));
}

async function sendExcel(res, filename, sheetName, columns, rows) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'INSURVEXA';
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetName || 'Export');

  ws.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width || 20,
  }));

  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };

  for (const row of rows) {
    const obj = {};
    for (const c of columns) {
      obj[c.key] = typeof c.value === 'function' ? c.value(row) : (row[c.key] ?? '');
    }
    ws.addRow(obj);
  }

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

function sendPdfReport(res, filename, title, subtitle, columns, rows) {
  const doc = new PDFDocument({ margin: 36, size: 'A4', layout: columns.length > 5 ? 'landscape' : 'portrait' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
  doc.pipe(res);

  doc.fontSize(18).fillColor('#1e293b').text(title, { align: 'left' });
  if (subtitle) {
    doc.moveDown(0.2).fontSize(10).fillColor('#64748b').text(subtitle);
  }
  doc.moveDown(0.3).fontSize(8).fillColor('#94a3b8').text(`Generated: ${new Date().toLocaleString('en-IN')}`);
  doc.moveDown(0.8);

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const colWidth = pageWidth / Math.max(1, columns.length);

  // Header row
  const startY = doc.y;
  doc.rect(doc.page.margins.left, startY, pageWidth, 22).fill('#4f46e5');
  doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
  columns.forEach((c, idx) => {
    doc.text(String(c.header), doc.page.margins.left + idx * colWidth + 4, startY + 7, {
      width: colWidth - 8,
      ellipsis: true,
      lineBreak: false,
    });
  });

  let y = startY + 24;
  doc.font('Helvetica').fontSize(8);

  rows.forEach((row, rIdx) => {
    if (y > doc.page.height - doc.page.margins.bottom - 24) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    if (rIdx % 2 === 1) {
      doc.rect(doc.page.margins.left, y - 2, pageWidth, 18).fill('#f8fafc');
    }
    doc.fillColor('#334155');
    columns.forEach((c, idx) => {
      const val = typeof c.value === 'function' ? c.value(row) : (row[c.key] ?? '');
      doc.text(String(val), doc.page.margins.left + idx * colWidth + 4, y + 2, {
        width: colWidth - 8,
        ellipsis: true,
        lineBreak: false,
      });
    });
    y += 18;
  });

  if (!rows.length) {
    doc.fillColor('#64748b').text('No matching records found for this report.', doc.page.margins.left, y + 10);
  }

  doc.end();
}

async function parseImportFile(filePath) {
  const wb = new ExcelJS.Workbook();
  const isCsv = filePath.toLowerCase().endsWith('.csv');
  const ws = isCsv ? await wb.csv.readFile(filePath) : (await wb.xlsx.readFile(filePath)).worksheets[0];

  if (!ws || ws.rowCount < 2) return [];

  const headers = [];
  ws.getRow(1).eachCell((cell, colNumber) => {
    headers[colNumber] = String(cell.value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
  });

  const records = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj = {};
    let hasValue = false;
    headers.forEach((h, colNumber) => {
      if (!h) return;
      let val = row.getCell(colNumber).value;
      if (val && typeof val === 'object') {
        val = val.text || val.result || (val.richText ? val.richText.map((t) => t.text).join('') : '');
      }
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        hasValue = true;
        obj[h] = String(val).trim();
      }
    });
    if (hasValue) records.push(obj);
  }
  return records;
}

module.exports = { sendCsv, sendExcel, sendPdfReport, parseImportFile };
