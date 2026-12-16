import PDFDocument from 'pdfkit'
import sharp from 'sharp'
import { types } from '../validators/clinical.js'
export const banner = 'SYNTHETIC DEMO DATA — NOT A REAL PATIENT RECORD'
const names = [
  'Elena Brooks',
  'Noah Ashford',
  'Maya Patel',
  'Luca Silva',
  'Ivy Chen',
  'Sam Rivera',
  'Juno Wells',
  'Ravi Ellis',
  'Aria Bennett',
  'Finn Cooper',
]
export function sample(i: number) {
  const [first_name, last_name] = names[i].split(' ')
  return {
    first_name,
    last_name,
    mrn: 'CP-' + (10701 + i),
    gender: i % 2 ? 'male' : 'female',
    dob: 1975 + i * 2 + '-03-12',
    contact: 'person' + i + '@example.test',
  }
}
export function fixture(i: number, n: number) {
  const p = sample(i),
    kind = types[(i * 2 + n) % 5]
  const first = [
    'Patient: ' + p.first_name + ' ' + p.last_name,
    'MRN: ' + p.mrn,
    'Date of birth: ' + p.dob,
    'Gender: ' + p.gender,
  ]
  const lines = [
    [
      'Diagnosis: Asthma',
      'Medication: Albuterol 90 mcg',
      'Allergy: Latex',
      'History: Asthma documented in 2021',
    ],
    [
      'Referrer: Lakeview Clinic',
      'Specialty: Cardiology',
      'Reason: Follow-up records',
      'Missing: Referrer phone number',
    ],
    ['Medication: Cetirizine 10 mg', 'Allergy: Penicillin', 'Medication: Saline spray 0.65%'],
    [
      'Laboratory: Hemoglobin 13.5 g/dL on 2026-03-02',
      'Laboratory: Sodium 139 mmol/L on 2026-03-02',
    ],
    [
      'History: Migraine recorded in 2022',
      'Procedure: Ultrasound on 2025-10-10',
      'Diagnosis: Migraine',
    ],
  ][types.indexOf(kind)]
  if (i === 2 && n === 0)
    lines.push('Date of birth: 1979-03-14', 'Conflict: Two different dates of birth')
  const scan = i === 4 && n === 1
  return { title: kind, patient: p, pages: scan ? [[...first, ...lines]] : [first, lines], scan }
}
export async function pdf(f: ReturnType<typeof fixture>): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, autoFirstPage: false })
  const buffers: Buffer[] = []
  const done = new Promise<Buffer>((ok, fail) => {
    doc.on('data', (b) => buffers.push(b))
    doc.on('end', () => ok(Buffer.concat(buffers)))
    doc.on('error', fail)
  })
  for (const [i, lines] of f.pages.entries()) {
    doc.addPage()
    if (f.scan) {
      const svg = `<svg width="1190" height="1684" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#f6f6f5"/>${[banner, f.title, ...lines].map((s, j) => `<text x="86" y="${110 + j * 95}" font-family="sans-serif" font-size="${j ? 33 : 26}">${s}</text>`).join('')}</svg>`
      doc.image(await sharp(Buffer.from(svg)).png().toBuffer(), 0, 0, { width: 595 })
    } else {
      doc.fillColor('#0e756e').font('Helvetica-Bold').fontSize(10).text(banner, 42, 43)
      doc.moveTo(42, 68).lineTo(550, 68).strokeColor('#b2d6d4').stroke()
      doc.fontSize(22).fillColor('#163452').text(f.title, 42, 103)
      doc
        .fontSize(11)
        .fillColor('#5c7489')
        .text('NORTHSTAR   /   TRAINING FILE     •     PAGE ' + (i + 1), 42, 148)
      lines.forEach((line, j) => {
        doc
          .font('Helvetica')
          .fontSize(13)
          .fillColor('#273b52')
          .text(line, 42, 204 + j * 50)
        doc
          .moveTo(42, 231 + j * 50)
          .lineTo(550, 231 + j * 50)
          .strokeColor('#e2e9ef')
          .stroke()
      })
    }
  }
  doc.end()
  return done
}
