/**
 * Formats an ISO timestamp into dual Thai Buddhist Era (dd/mm/yyyy พ.ศ.) and Gregorian (yyyy-mm-dd).
 */
export function formatDualDate(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);

  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const beYear = yyyy + 543;
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');

  return {
    thai: `${dd}/${mm}/${beYear} พ.ศ.`,
    gregorian: `${yyyy}-${mm}-${dd}`,
    time: `${hh}:${min}`,
    full: `${dd}/${mm}/${beYear} พ.ศ. (${yyyy}-${mm}-${dd}) ${hh}:${min}`,
  };
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** idx).toFixed(1)} ${units[idx]}`;
}
