import { strToU8, zipSync } from 'fflate';

export const odtMime = 'application/vnd.oasis.opendocument.text';
const xml = '<?xml version="1.0" encoding="UTF-8"?>';

export class InvalidXmlTextError extends Error {}

// Escape the draft before adding any markup. Each newline becomes a paragraph,
// including an empty paragraph after a final newline.
function paragraphs(text: string): string[] {
  if (/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(text)) {
    throw new InvalidXmlTextError('The draft contains characters XML cannot represent.');
  }

  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .split(/\r\n?|\n/);
}

export function toDocx(text: string): Uint8Array<ArrayBuffer> {
  const body = paragraphs(text)
    .map((line) => {
      if (!line) return '<w:p/>';
      const runs = line.replaceAll('\t', '</w:t><w:tab/><w:t xml:space="preserve">');
      return `<w:p><w:r><w:t xml:space="preserve">${runs}</w:t></w:r></w:p>`;
    })
    .join('');

  return zipSync({
    '[Content_Types].xml': strToU8(`${xml}
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
      </Types>`),
    '_rels/.rels': strToU8(`${xml}
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
      </Relationships>`),
    'word/document.xml': strToU8(`${xml}
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>${body}</w:body>
      </w:document>`),
  });
}

function odtParagraph(line: string): string {
  // ODF collapses raw whitespace. Keep ordinary word boundaries as single spaces.
  const content = line.replace(/ +|\t/g, (match, offset: number) => {
    if (match === '\t') return '<text:tab/>';
    if (match.length > 1) return `<text:s text:c="${match.length}"/>`;
    if (!line[offset - 1]?.trim() || !line[offset + 1]?.trim()) return '<text:s/>';
    return ' ';
  });
  return `<text:p>${content}</text:p>`;
}

export function toOdt(text: string): Uint8Array<ArrayBuffer> {
  const body = paragraphs(text).map(odtParagraph).join('');

  return zipSync({
    // OpenDocument readers identify the package by its first, uncompressed entry.
    mimetype: [strToU8(odtMime), { level: 0 }],
    'META-INF/manifest.xml': strToU8(`${xml}
      <manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
        <manifest:file-entry manifest:full-path="/" manifest:media-type="${odtMime}" manifest:version="1.2"/>
        <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
      </manifest:manifest>`),
    'content.xml': strToU8(`${xml}
      <office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
          xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2">
        <office:body><office:text>${body}</office:text></office:body>
      </office:document-content>`),
  });
}
