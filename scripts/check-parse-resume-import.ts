import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PDFParse } from 'pdf-parse'

const routeSource = readFileSync(
  resolve(process.cwd(), 'src/app/api/sme/parse-resume/route.ts'),
  'utf8'
)

if (routeSource.includes('pdf-parse/lib/pdf-parse')) {
  throw new Error('parse-resume route must use the public pdf-parse API, not the removed lib/pdf-parse subpath')
}

if (typeof PDFParse !== 'function') {
  throw new Error('pdf-parse public API did not expose PDFParse')
}

console.log('parse-resume import contract passed')
