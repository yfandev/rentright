// Generates samples/fictional-notice.pdf (clearly marked FICTIONAL).  npm run sample
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { SAMPLE_BANNER, SAMPLE_LINES } from '../samples/notice-content.js';

const out = new URL('../samples/fictional-notice.pdf', import.meta.url);
const doc = new PDFDocument({ size: 'LETTER', margin: 64, info: { Title: 'FICTIONAL sample rent increase notice', Author: 'RentRight sample generator' } });
doc.pipe(fs.createWriteStream(out));
doc.rect(0, 0, doc.page.width, 34).fill('#FFBAFF');
doc.fillColor('#5a1a55').font('Helvetica-Bold').fontSize(9).text(SAMPLE_BANNER, 64, 13, { width: doc.page.width - 128, align: 'center' });
doc.fillColor('#000').moveDown(3);
doc.y = 80;
for (const l of SAMPLE_LINES) {
  if (l.style === 'title') doc.font('Helvetica-Bold').fontSize(16).text(l.t, { align: 'left' }).moveDown(0.6);
  else doc.font('Helvetica').fontSize(11).text(l.t || ' ', { lineGap: 3 }).moveDown(0.3);
}
doc.moveDown(2).font('Helvetica-Oblique').fontSize(8).fillColor('#666').text('This document was generated for demonstration. The landlord, tenant, address and amounts are invented.');
doc.end();
console.log('wrote samples/fictional-notice.pdf');
