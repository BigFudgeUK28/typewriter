import { odtMime, toDocx, toOdt } from './OfficeDocuments';
import { toRtf } from './Rtf';

export type ExportFormat = 'txt' | 'rtf' | 'docx' | 'odt';

export function draftFilename(date: Date, format: ExportFormat = 'txt'): string {
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  const day = [
    date.getFullYear(),
    twoDigits(date.getMonth() + 1),
    twoDigits(date.getDate()),
  ];
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(twoDigits);
  return `draft-${day.join('-')}-${time.join('')}.${format}`;
}

export function draftFile(text: string, format: ExportFormat): Blob {
  switch (format) {
    case 'txt':
      return new Blob([text], { type: 'text/plain;charset=utf-8' });
    case 'rtf':
      return new Blob([toRtf(text)], { type: 'application/rtf' });
    case 'docx':
      return new Blob([toDocx(text)], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    case 'odt':
      return new Blob([toOdt(text)], { type: odtMime });
  }
}

export function downloadDraft(text: string, format: ExportFormat): void {
  const url = URL.createObjectURL(draftFile(text, format));
  const link = document.createElement('a');
  link.href = url;
  link.download = draftFilename(new Date(), format);
  document.body.append(link);

  try {
    link.click();
  } finally {
    link.remove();
    // Keep the object URL alive until the browser has had time to start the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
