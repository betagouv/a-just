/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 * Règles de l'import des agents TPR. Supprimer ce dossier une fois la mise en production terminée.
 */
import { csvToArrayJson } from '../utils/csv'
import { juridictionLabelExceptions } from '../constants/juridiction-type'
import { posad as posadToEtp } from '../constants/hr'

const OPEN_ENDED_YEAR = 2900
const IGNORED_FONCTION = new Set(['', '_NR', 'NR', 'N/A', 'NA'])
const JUGE_FONCTION_CODES = new Set(['JLF'])
const PLACE_ALIASES = [
  ['VIRE', 'VIRE NORMANDIE'],
  ['SAINT DIE', 'SAINT DIE DES VOSGES'],
  ['OLORON SAINTE MARIE', 'OLORON STE MARIE'],
]

/**
 * Le codejur d'un tribunal de proximité commence par TPR (TPR ou TPRX).
 * @param {string} codejur
 * @returns {boolean}
 */
export function isTprCodejur(codejur) {
  return String(codejur || '').trim().toUpperCase().startsWith('TPR')
}

/**
 * @param {string} file
 * @returns {string}
 */
export function detectDelimiter(file) {
  const line = String(file || '').split(/\r?\n/).find((row) => row.trim()) || ''
  const counts = [
    [';', (line.match(/;/g) || []).length],
    [',', (line.match(/,/g) || []).length],
    ['\t', (line.match(/\t/g) || []).length],
  ]
  counts.sort((a, b) => b[1] - a[1])
  return counts[0][1] > 0 ? counts[0][0] : ';'
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeMatricule(value) {
  let text = String(value ?? '').trim().replace(/\s+/g, '')
  if (/^\d+\.0+$/.test(text)) text = text.replace(/\.0+$/, '')
  return text
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeLabel(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/['’]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function compact(value) {
  return normalizeLabel(value).replace(/[^A-Z0-9]/g, '')
}

/**
 * Le matricule enregistré peut être suivi du prénom : on cherche le numéro entier, pas une égalité stricte.
 * @param {unknown} stored
 * @param {unknown} matricule
 * @returns {boolean}
 */
export function containsMatricule(stored, matricule) {
  const hay = compact(stored)
  const needle = compact(matricule)
  if (!needle || !hay) return false

  let from = 0
  while (from < hay.length) {
    const at = hay.indexOf(needle, from)
    if (at === -1) return false
    const before = hay[at - 1]
    const after = hay[at + needle.length]
    const stuckToDigit = (before && /\d/.test(before)) || (after && /\d/.test(after))
    if (!stuckToDigit) return true
    from = at + 1
  }
  return false
}

/**
 * @param {string} codejur
 * @param {Array<{ import: string, ielst: string }>} [exceptions]
 * @returns {string[]}
 */
export function tprxSearchLabels(codejur, exceptions = juridictionLabelExceptions) {
  const raw = String(codejur || '').trim().replace(/\s+/g, ' ').toUpperCase()
  let primary = raw
  if (!primary.startsWith('TPRX') && primary.startsWith('TPR')) {
    primary = `TPRX${primary.slice(3)}`
  }

  const labels = new Set([primary])
  const primaryNorm = normalizeLabel(primary)
  const rawNorm = normalizeLabel(raw)
  for (const alias of aliasLabels(primaryNorm)) labels.add(alias)
  for (const exception of exceptions) {
    const importNorm = normalizeLabel(exception.import)
    if (importNorm && (importNorm === primaryNorm || importNorm === rawNorm)) {
      labels.add(String(exception.ielst || '').trim().toUpperCase())
    }
  }
  return [...labels].filter(Boolean)
}

/**
 * VIRE, SAINT DIE et OLORON SAINTE MARIE n'ont pas le même libellé dans A-JUST.
 * @param {string} label
 * @returns {string[]}
 */
export function aliasLabels(label) {
  const norm = normalizeLabel(label)
  const aliases = []
  for (const [from, to] of PLACE_ALIASES) {
    const source = normalizeLabel(from)
    if (norm !== source && !norm.endsWith(` ${source}`)) continue
    const prefix = norm.slice(0, norm.length - source.length)
    aliases.push(normalizeLabel(`${prefix}${to}`))
  }
  return aliases
}

/**
 * @param {Array<{ id: number, label: string, backup_id: number | null }>} tprxList
 * @param {string} codejur
 * @returns {{ tprx: { id: number, label: string, backup_id: number | null } | null, error: string | null }}
 */
export function matchTprx(tprxList, codejur) {
  const candidates = new Set(tprxSearchLabels(codejur).map(normalizeLabel))
  const found = (tprxList || []).filter((item) => candidates.has(normalizeLabel(item.label)))
  if (found.length === 1) return { tprx: found[0], error: null }
  if (found.length > 1) {
    return { tprx: null, error: `plusieurs TPRX correspondent à ${codejur} : ${found.map((item) => item.label).join(', ')}` }
  }
  return { tprx: null, error: `TPRX introuvable pour le codejur ${codejur}` }
}

/**
 * @param {unknown} value
 * @returns {Date | null}
 */
export function parseFrenchDate(value) {
  const text = String(value ?? '').trim()
  if (!text) return null

  let year
  let month
  let day
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  const french = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/)
  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else if (french) {
    day = Number(french[1])
    month = Number(french[2])
    year = Number(french[3])
  } else {
    return null
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return date
}

/**
 * 01.01.2999 marque une fin non renseignée.
 * @param {Date | null} date
 * @returns {boolean}
 */
export function isOpenEnded(date) {
  return !!date && date.getFullYear() >= OPEN_ENDED_YEAR
}

/**
 * @param {Date | null} date
 * @returns {string}
 */
export function formatDay(date) {
  if (!date) return ''
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${day}/${month}/${date.getFullYear()}`
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
export function parseNumber(value) {
  const text = String(value ?? '').trim().replace(/\s/g, '').replace(',', '.')
  if (!text) return null
  const number = Number(text)
  return Number.isFinite(number) ? number : null
}

/**
 * etp_t prime. La posad ne sert que s'il est absent.
 * @param {unknown} etpT
 * @param {unknown} posadCode
 * @param {Record<string, number>} [map]
 * @returns {{ etp: number | null, source: 'etp_t' | 'posad' | null }}
 */
export function parseEtp(etpT, posadCode, map = posadToEtp) {
  const fromFile = parseNumber(etpT)
  if (fromFile != null) return { etp: fromFile, source: 'etp_t' }

  const key = String(posadCode || '').trim().toLowerCase()
  if (key && Object.prototype.hasOwnProperty.call(map, key)) {
    return { etp: map[key], source: 'posad' }
  }
  return { etp: null, source: null }
}

/**
 * Un contentieux sans restriction est disponible partout, donc sur le TPRX.
 * @param {number[] | null | undefined} onlyToHrBackup
 * @param {number} backupId
 * @returns {boolean}
 */
export function contentieuxAvailableOnBackup(onlyToHrBackup, backupId) {
  if (onlyToHrBackup == null) return true
  if (!Array.isArray(onlyToHrBackup) || !onlyToHrBackup.length) return false
  return onlyToHrBackup.map(Number).includes(Number(backupId))
}

/**
 * @param {{ matricule?: string, registration_number?: string, first_name?: string, firstName?: string, last_name?: string, lastName?: string }} agent
 * @param {string} matricule
 * @param {string} prenom
 * @param {string} nom
 * @returns {number}
 */
export function scoreAgent(agent, matricule, prenom, nom) {
  const inMatricule = containsMatricule(agent.matricule, matricule)
  const inRegistration = containsMatricule(agent.registration_number, matricule)
  if (!inMatricule && !inRegistration) return 0

  let score = 1
  const first = compact(prenom)
  const storedFirst = compact(agent.first_name || agent.firstName)
  const storedMat = compact(agent.matricule)
  const storedReg = compact(agent.registration_number)
  if (first && (storedFirst.includes(first) || storedMat.includes(first) || storedReg.includes(first))) score += 4
  if (first && (storedMat.includes(compact(matricule) + first) || storedReg.includes(compact(matricule) + first))) score += 2

  const last = compact(nom)
  const storedLast = compact(agent.last_name || agent.lastName)
  if (last && (storedLast.includes(last) || storedReg.includes(last))) score += 1
  return score
}

/**
 * @param {Array<object>} candidates
 * @param {{ matricule: string, prenom: string, nom: string }} identity
 * @returns {{ agent: object | null, ambiguous: object[] }}
 */
export function pickAgent(candidates, identity) {
  const scored = (candidates || [])
    .map((agent) => ({ agent, score: scoreAgent(agent, identity.matricule, identity.prenom, identity.nom) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)

  if (!scored.length) return { agent: null, ambiguous: [] }
  const best = scored[0].score
  const top = scored.filter((item) => item.score === best).map((item) => item.agent)
  if (top.length > 1) return { agent: null, ambiguous: top }
  return { agent: top[0], ambiguous: [] }
}

/**
 * Plusieurs fiches pour un même matricule : seules celles qui ont une situation comptent.
 * S'il en reste au moins deux, aucune n'est retenue.
 * @param {Array<{ id: number }>} candidates
 * @param {Array<number>} idsWithSituation
 * @returns {{ agent: object | null, ambiguous: object[], ignoredWithoutSituation: number }}
 */
export function resolveDuplicateMatricules(candidates, idsWithSituation) {
  const list = candidates || []
  if (list.length < 2) {
    return { agent: list[0] || null, ambiguous: [], ignoredWithoutSituation: 0 }
  }

  const withSituation = new Set((idsWithSituation || []).map(Number))
  const kept = list.filter((agent) => withSituation.has(Number(agent.id)))
  if (kept.length > 1) {
    return { agent: null, ambiguous: kept, ignoredWithoutSituation: list.length - kept.length }
  }
  if (kept.length === 1) {
    return { agent: kept[0], ambiguous: [], ignoredWithoutSituation: list.length - 1 }
  }
  return { agent: null, ambiguous: [], ignoredWithoutSituation: list.length }
}

/**
 * Une fiche n'est pas créée quand etp_t vaut 0.
 * @param {unknown} etpT
 * @returns {boolean}
 */
export function isZeroEtpT(etpT) {
  return parseNumber(etpT) === 0
}
/**
 * @param {string} code
 * @returns {string}
 */
export function normalizeFonctionCode(code) {
  return String(code || '').trim().toUpperCase().replace(/\s+/g, ' ')
}

/**
 * @param {Array<{ id: number, code: string, label: string, category_id: number }>} fonctions
 * @param {string} code
 * @param {string} label
 * @param {number | null} greffeId
 * @param {number | null} [magistratId]
 * @returns {{ id: number, code: string, label: string, category_id: number } | null}
 */
export function matchFonction(fonctions, code, label, greffeId, magistratId = null) {
  const original = normalizeFonctionCode(code)
  const isJuge = JUGE_FONCTION_CODES.has(original)
  const wanted = isJuge ? 'J' : original
  if (wanted && !IGNORED_FONCTION.has(wanted)) {
    const byCode = (fonctions || []).filter((item) => normalizeFonctionCode(item.code) === wanted)
    if (byCode.length) {
      if (isJuge) {
        return byCode.find((item) => magistratId != null && item.category_id === magistratId)
          || byCode.find((item) => normalizeLabel(item.label) === 'JUGE')
          || byCode[0]
      }
      return byCode.find((item) => item.category_id === greffeId) || byCode[0]
    }
  }

  const wantedLabel = normalizeLabel(label)
  if (!wantedLabel) return null
  const byLabel = (fonctions || []).filter((item) => normalizeLabel(item.label) === wantedLabel)
  return byLabel.length === 1 ? byLabel[0] : null
}

/**
 * @param {string} frontUrl
 * @param {number} id
 * @returns {string}
 */
export function agentUrl(frontUrl, id) {
  return `${String(frontUrl || '').replace(/\/$/, '')}/resource-humaine/${id}`
}

/**
 * @param {object} row
 * @returns {string}
 */
export function displayName(row) {
  const last = row.nomUsage || row.nom || row.nomMarital || ''
  return `${row.prenom || ''} ${last}`.replace(/\s+/g, ' ').trim()
}

function cell(row, keys) {
  for (const key of keys) {
    const value = row?.[key]
    if (value != null && String(value).trim() !== '') return String(value).trim()
  }
  return ''
}

/**
 * @param {object} row
 * @param {number} line
 */
export function normalizeRow(row, line) {
  return {
    line,
    hmatricule: normalizeMatricule(cell(row, ['hmatricule', 'matricule'])),
    prenom: cell(row, ['prenom']),
    nom: cell(row, ['nom']),
    nomUsage: cell(row, ['nom_usage']),
    nomMarital: cell(row, ['nom_marital']),
    codejur: cell(row, ['codejur', 'code_jur']),
    debut: cell(row, ['debut', 'date_arrivee', 'date_aff']),
    fin: cell(row, ['fin', 'date_depart', 'date_sortie']),
    fonction: cell(row, ['fonction']),
    fonctionNl: cell(row, ['fonction_nl']),
    posad: cell(row, ['posad']),
    etpT: cell(row, ['etp_t', 'etpt']),
  }
}

/**
 * @param {string} file
 */
export async function readEffectifFile(file) {
  const text = String(file || '')
  if (text.startsWith('PK')) {
    throw new Error('Déposez le classeur Excel depuis l’admin, ou exportez-le en CSV.')
  }

  const rows = await csvToArrayJson(text, { delimiter: detectDelimiter(text) })
  const agents = []
  rows.forEach((row, index) => {
    const normalized = normalizeRow(row, index + 2)
    if (isTprCodejur(normalized.codejur)) agents.push(normalized)
  })

  return {
    totalRows: rows.length,
    ignored: rows.length - agents.length,
    agents,
  }
}

/**
 * @param {string[]} parts
 * @returns {string}
 */
export function reportLine(parts) {
  return parts.filter((part) => part != null && part !== '').join(' | ')
}
