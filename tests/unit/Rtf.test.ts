import { describe, expect, it } from 'vitest';
import { toRtf } from '../../src/platform/Rtf';

describe('toRtf', () => {
  it('wraps plain text without adding styles or a final paragraph', () => {
    expect(toRtf('')).toBe('{\\rtf1\\ansi\\uc1 }');
    expect(toRtf('  A  B  ')).toBe('{\\rtf1\\ansi\\uc1   A  B  }');
  });

  it('escapes literal RTF syntax, including a trailing backslash', () => {
    expect(toRtf('{\\b literal}\\')).toBe('{\\rtf1\\ansi\\uc1 \\{\\\\b literal\\}\\\\}');
  });

  it('preserves tabs, blank lines, indentation and mixed line endings', () => {
    expect(toRtf('a\t b\r\n\r\n c\rd\ne')).toBe(
      '{\\rtf1\\ansi\\uc1 a\\tab  b\\par \\par  c\\par d\\par e}',
    );
  });

  it('terminates a final empty paragraph so RichEdit retains the last newline', () => {
    expect(toRtf('a\n')).toBe('{\\rtf1\\ansi\\uc1 a\\par \\par}');
    expect(toRtf('\r\n\r\n')).toBe('{\\rtf1\\ansi\\uc1 \\par \\par \\par}');
  });

  it('preserves Danish letters and combining marks as ASCII escapes', () => {
    expect(toRtf('æøå ÆØÅ e\u0301')).toBe(
      '{\\rtf1\\ansi\\uc1 \\u230?\\u248?\\u229? \\u198?\\u216?\\u197? e\\u769?}',
    );
  });

  it('uses signed 16-bit values and emits both halves of a supplementary character', () => {
    expect(toRtf('\u7fff\u8000😀')).toBe(
      '{\\rtf1\\ansi\\uc1 \\u32767?\\u-32768?\\u-10179?\\u-8704?}',
    );
  });
});
