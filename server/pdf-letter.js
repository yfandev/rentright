// Render a letter body to a PDF (pdfkit, no network). Returns a Buffer.
import PDFDocument from 'pdfkit';

export function letterToPdf(body, { title = 'Letter regarding rent increase notice' } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margins: { top: 72, bottom: 72, left: 72, right: 72 }, info: { Title: title, Producer: 'RentRight', Creator: 'RentRight' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.font('Helvetica').fontSize(11).fillColor('#222222');
    for (const para of String(body).split('\n')) {
      if (para.trim() === '') doc.moveDown(0.7);
      else doc.text(para, { lineGap: 3, link: /^https?:\/\/\S+$/.test(para.trim()) ? para.trim() : undefined });
    }
    doc.end();
  });
}
