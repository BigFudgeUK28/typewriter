export function toRtf(text: string): string {
  // Match individual UTF-16 units (no /u flag). RTF needs two escapes for a surrogate pair.
  const body = text.replace(/\r\n|[\\{}]|[^\x20-\x7e]/g, (part) => {
    if (part === '\r\n' || part === '\n' || part === '\r') return '\\par ';
    if (part === '\t') return '\\tab ';
    if (part === '\\' || part === '{' || part === '}') return '\\' + part;

    const unit = part.charCodeAt(0);
    const signed = unit >= 0x8000 ? unit - 0x10000 : unit;
    return `\\u${signed}?`;
  });

  // RichEdit consumes a final paragraph mark. Terminate an explicitly empty last line.
  const end = /[\r\n]$/.test(text) ? '\\par' : '';
  return `{\\rtf1\\ansi\\uc1 ${body}${end}}`;
}
