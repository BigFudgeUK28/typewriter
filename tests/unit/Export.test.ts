import { strFromU8, unzipSync } from 'fflate';
import { expect, it } from 'vitest';
import { draftFile, draftFilename } from '../../src/platform/Export';
import { InvalidXmlTextError } from '../../src/platform/OfficeDocuments';

it('uses the local date and a filesystem-safe, zero-padded time', () => {
  expect(draftFilename(new Date(2026, 0, 3, 4, 5, 6))).toBe(
    'draft-2026-01-03-040506.txt',
  );
});

it.each([
  ['txt', 'text/plain;charset=utf-8'],
  ['rtf', 'application/rtf'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['odt', 'application/vnd.oasis.opendocument.text'],
] as const)('matches the filename and MIME type for %s', (format, mime) => {
  expect(draftFilename(new Date(), format)).toMatch(new RegExp(`\\.${format}$`));
  expect(draftFile('Hello', format).type).toBe(mime);
});

const sample = '  Æøå & <tag>🌊  \r\n\r\nA\tB\n';

it('creates editable Word paragraphs with escaped text, tabs and empty lines', async () => {
  const bytes = await draftFile(sample, 'docx').arrayBuffer();
  const parts = unzipSync(new Uint8Array(bytes));
  expect(strFromU8(parts['[Content_Types].xml']!)).toContain(
    'PartName="/word/document.xml"',
  );
  expect(strFromU8(parts['_rels/.rels']!)).toContain('Target="word/document.xml"');
  const xml = strFromU8(parts['word/document.xml']!);
  expect(xml).toContain('<w:t xml:space="preserve">  Æøå &amp; &lt;tag&gt;🌊  </w:t>');
  expect(xml).toContain('</w:p><w:p/><w:p>');
  expect(xml).toContain('A</w:t><w:tab/><w:t xml:space="preserve">B</w:t>');
  expect(xml).toContain('<w:p/></w:body>');
});

it('starts ODT with the uncompressed MIME entry and encodes significant spaces', async () => {
  const blob = draftFile(sample, 'odt');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  // ZIP local header offsets for compression method, extra field length and name.
  const header = new DataView(bytes.buffer);
  expect(header.getUint16(8, true)).toBe(0);
  expect(header.getUint16(28, true)).toBe(0);
  expect(strFromU8(bytes.slice(30, 38 + blob.type.length))).toBe('mimetype' + blob.type);
  const parts = unzipSync(bytes);
  expect(strFromU8(parts['META-INF/manifest.xml']!)).toContain(
    'manifest:full-path="content.xml"',
  );
  const xml = strFromU8(parts['content.xml']!);
  expect(xml).toContain(
    '<text:s text:c="2"/>Æøå &amp; &lt;tag&gt;🌊<text:s text:c="2"/>',
  );
  expect(xml).toContain('<text:p></text:p><text:p>A<text:tab/>B</text:p>');
  expect(xml).toContain('<text:p></text:p></office:text>');
});

it('keeps plain text available if the draft contains an unsupported XML character', async () => {
  const text = 'a\u0000b';
  expect(() => draftFile(text, 'docx')).toThrow(InvalidXmlTextError);
  expect(() => draftFile(text, 'odt')).toThrow(InvalidXmlTextError);
  expect(await draftFile(text, 'txt').text()).toBe(text);
});
