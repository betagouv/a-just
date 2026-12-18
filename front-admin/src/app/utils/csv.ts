/**
 * Découpe une ligne CSV simple (sans séparateur dans les valeurs) et retire les guillemets
 * @param line
 * @param delimiter
 * @returns
 */
export function splitCsvLine(line: string, delimiter: string = ',') {
  return line
    .replace(/\r$/, '')
    .split(delimiter)
    .map((cell) => cell.trim().replace(/^"(.*)"$/, '$1'));
}

/**
 * Nom de colonne tel que l'API le lit (utils/csv.js) : espaces en _, sans accents, en minuscules
 * @param header
 * @returns
 */
export function normalizeCsvHeader(header: string) {
  return header
    .replace(/^﻿/, '')
    .replace(/ /g, '_')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * Lignes non vides d'un fichier CSV, entête comprise
 * @param content
 * @returns
 */
export function csvLines(content: string) {
  return content.split('\n').filter((line) => line.trim() !== '');
}
