/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 * Convertit le classeur en CSV point-virgule pour l'API.
 */
import * as xlsx from 'xlsx';
import { exportFileToString } from '../../utils/file';

export async function spreadsheetToCsv(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    const text = await exportFileToString(file);
    return String(text ?? '');
  }

  const buffer = await file.arrayBuffer();
  const book = xlsx.read(buffer, { type: 'array', cellDates: false, dateNF: 'dd/mm/yyyy' });
  const sheet = book.Sheets[book.SheetNames[0]];
  const rows = xlsx.utils.sheet_to_json(sheet, {
    header: 1,
    raw: false,
    defval: '',
    dateNF: 'dd/mm/yyyy',
  }) as unknown[][];

  return rows
    .map((row) =>
      (row || [])
        .map((cell) => {
          const text = cell == null ? '' : String(cell);
          if (/[;"\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
          return text;
        })
        .join(';'),
    )
    .join('\n');
}
