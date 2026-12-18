/**
 * Taille d'un fichier lisible (Ko ou Mo)
 * @param bytes
 * @returns
 */
export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) {
    return Math.max(1, Math.round(bytes / 1024)) + ' Ko';
  }
  return (bytes / 1024 / 1024).toFixed(1).replace('.', ',') + ' Mo';
}

/**
 * Durée lisible (2,4 s, 45 s, 3 min 05 s)
 * @param ms
 * @returns
 */
export function formatDuration(ms: number | null) {
  if (ms === null) return '';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return ms < 10000
      ? (ms / 1000).toFixed(1).replace('.', ',') + ' s'
      : seconds + ' s';
  }
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
}
