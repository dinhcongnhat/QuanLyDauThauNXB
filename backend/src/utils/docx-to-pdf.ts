import { execFile } from 'child_process';
import { createHash } from 'node:crypto';
import { promises as fsPromises } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const maxCachedBytes = 32 * 1024 * 1024;
const maxCachedEntries = 32;
const cacheLifetimeMs = 5 * 60 * 1000;
const conversions = new Map<string, Promise<Buffer>>();
const pdfCache = new Map<string, { pdf: Buffer; expiresAt: number }>();
let cachedBytes = 0;

/**
 * Convert a DOCX buffer to PDF using LibreOffice asynchronously.
 * Uses a per-invocation UserInstallation profile so concurrent requests
 * never contend on the shared LibreOffice profile lock.
 */
export async function convertDocxToPdf(docxBuffer: Buffer): Promise<Buffer> {
  // Callers obtain the authorized DOCX first. Only identical bytes can reuse a PDF.
  const key = createHash('sha256').update(docxBuffer).digest('hex');
  const cached = pdfCache.get(key);
  if (cached) {
    pdfCache.delete(key);
    if (cached.expiresAt > Date.now()) {
      pdfCache.set(key, cached);
      return cached.pdf;
    }
    cachedBytes -= cached.pdf.length;
  }

  const pending = conversions.get(key);
  if (pending) return pending;

  const conversion = runLibreOffice(docxBuffer)
    .then((pdf) => {
      if (pdf.length > maxCachedBytes) return pdf;

      for (const [oldKey, oldEntry] of pdfCache) {
        if (pdfCache.size < maxCachedEntries && cachedBytes + pdf.length <= maxCachedBytes) break;
        pdfCache.delete(oldKey);
        cachedBytes -= oldEntry.pdf.length;
      }
      pdfCache.set(key, { pdf, expiresAt: Date.now() + cacheLifetimeMs });
      cachedBytes += pdf.length;
      return pdf;
    })
    .finally(() => conversions.delete(key));
  conversions.set(key, conversion);
  return conversion;
}

async function runLibreOffice(docxBuffer: Buffer): Promise<Buffer> {
  const tempDir = await fsPromises.mkdtemp(join(tmpdir(), 'docx2pdf-'));
  const profileDir = join(tempDir, 'lo-profile');
  const inputPath = join(tempDir, 'input.docx');
  const outputPath = join(tempDir, 'input.pdf');

  try {
    await fsPromises.writeFile(inputPath, docxBuffer);

    await execFileAsync(
      'libreoffice',
      [
        `-env:UserInstallation=file://${profileDir}`,
        '--headless',
        '--norestore',
        '--convert-to',
        'pdf',
        '--outdir',
        tempDir,
        inputPath,
      ],
      { timeout: 30000 },
    );

    return await fsPromises.readFile(outputPath);
  } finally {
    await fsPromises.rm(tempDir, { recursive: true, force: true }).catch(() => { });
  }
}
