import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { Document, Packer, Paragraph } from 'docx';
import { renderDocxTemplate } from '../src/utils/docx-template-renderer';
import { convertDocxToPdf } from '../src/utils/docx-to-pdf';

async function main() {
  const executable = execFileSync('which', ['libreoffice'], { encoding: 'utf8' }).trim();
  const folder = await fs.mkdtemp(join(tmpdir(), 'pdf-cache-test-'));
  const callsPath = join(folder, 'calls');
  const oldPath = process.env.PATH;
  const docx = (text: string) => Packer.toBuffer(new Document({
    sections: [{ children: [new Paragraph(text)] }],
  }));

  try {
    await fs.writeFile(join(folder, 'libreoffice'),
      [
        '#!/bin/sh',
        `printf 'conversion\\n' >> '${callsPath}'`,
        'for input_path; do :; done',
        '[ -s "$input_path" ] || exit 1',
        `exec '${executable}' "$@"`,
        '',
      ].join('\n'),
      { mode: 0o700 });
    process.env.PATH = `${folder}${delimiter}${oldPath}`;
    const template = join(folder, 'template.docx');
    await fs.writeFile(template, await docx('{{TenDuAn}}'));
    const original = await renderDocxTemplate(template, { TenDuAn: 'Original document' });

    const pdf = await convertDocxToPdf(original);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    await setTimeout(2_100); // ZIP timestamps have a two-second resolution.
    const rerendered = await renderDocxTemplate(template, { TenDuAn: 'Original document' });
    const repeat = await convertDocxToPdf(rerendered);
    assert.equal((await fs.readFile(callsPath, 'utf8')).trim().split('\n').length, 1);
    assert.deepEqual(repeat, pdf);

    const revised = await renderDocxTemplate(template, { TenDuAn: 'Edited document' });
    const [first, second] = await Promise.all([convertDocxToPdf(revised), convertDocxToPdf(revised)]);
    assert.deepEqual(first, second);
    assert.notDeepEqual(first, pdf);
    assert.equal((await fs.readFile(callsPath, 'utf8')).trim().split('\n').length, 2);

    for (let i = 0; i < 2; i++) {
      await assert.rejects(convertDocxToPdf(Buffer.alloc(0)));
    }
    assert.equal((await fs.readFile(callsPath, 'utf8')).trim().split('\n').length, 4);
    console.log('PASS concurrent and repeated conversions are reused, revisions and failures are retried');
  } finally {
    process.env.PATH = oldPath;
    await fs.rm(folder, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
