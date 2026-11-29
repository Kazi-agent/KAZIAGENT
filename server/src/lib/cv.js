import JSZip from 'jszip'
import mammoth from 'mammoth'
import { extractText, getDocumentProxy } from 'unpdf'
import { fail } from './errors.js'

export const MAX_CV = 5 * 1024 * 1024
const MIME = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
const bad = (msg) => fail(400, msg, { cv: msg })

export async function inspectCv(file) {
  if (!file) bad('Upload your CV (PDF or DOCX).')
  if (file.size > MAX_CV) bad('Your CV is too large. The limit is 5MB.')
  const ext = file.originalname.toLowerCase().split('.').pop()
  if (!MIME[ext] || file.mimetype !== MIME[ext]) bad('Your CV must be a PDF or DOCX file.')
  const buf = file.buffer
  let text = ''
  if (ext === 'pdf') {
    if (buf.subarray(0, 5).toString() !== '%PDF-') bad('This file is not a valid PDF.')
    if (buf.includes('/Encrypt')) bad('Password-protected files are not accepted.')
    try {
      const doc = await getDocumentProxy(new Uint8Array(buf))
      if (doc.numPages > 30) bad('Your CV has too many pages.')
      text = (await extractText(doc, { mergePages: true })).text
    } catch (e) { if (e.status) throw e; bad('We could not open this PDF. Please upload another copy.') }
  } else {
    if (buf.subarray(0, 2).toString() !== 'PK') bad('This file is not a valid DOCX.')
    try {
      const zip = await JSZip.loadAsync(buf)
      const names = Object.keys(zip.files)
      if (!names.includes('word/document.xml') || names.some((n) => /vbaProject|\.bin$/i.test(n))) bad('This DOCX is not accepted. Files with macros are blocked.')
      const unpacked = Object.values(zip.files).reduce((sum, f) => sum + (f._data?.uncompressedSize || 0), 0)
      if (unpacked > 40 * 1024 * 1024 || names.length > 2000) bad('This DOCX is too large when opened.')
      text = (await mammoth.extractRawText({ buffer: buf })).value
    } catch (e) { if (e.status) throw e; bad('We could not open this DOCX. Please upload another copy.') }
  }
  return { ext, mime: MIME[ext], text: text.slice(0, 100_000) }
}

// CV text is only ever compared with a fixed word list. It is never executed or treated as instructions.
const KNOWN = ['accounting','bookkeeping','quickbooks','excel','sales','marketing','customer service','cashier','driving','delivery','cctv installation','networking','wifi installation','phone repair','laptop repair','computer repair','ict support','php','mysql','python','javascript','react','node.js','web design','graphic design','data entry','typing','teaching','nursing','cooking','waiter','housekeeping','cleaning','security','plumbing','electrical','welding','carpentry','masonry','mechanic','tailoring','hairdressing','farming','procurement','store keeping','human resource','communication','m-pesa','photography','video editing','receptionist']
export function skillsFromText(text) {
  const s = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `
  return KNOWN.filter((k) => new RegExp(`(?<![a-z])${k.replace(/[.+]/g, '\\$&')}(?![a-z])`).test(s))
}
