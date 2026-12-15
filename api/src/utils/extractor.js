import { cloneDeep, isNumber, orderBy, sortBy, sumBy, toUpper, uniqBy } from 'lodash'
import { ABSENTEISME_LABELS, CET_LABEL, DELEGATION_TJ, INDISPO_L3 } from '../constants/referentiel'
import { findSituation, generateHRIndexes } from './human-resource'
import { getHRVentilation, getHRVentilationOld } from '../utils/calculator'
import { FUNCTIONS_ONLY_FOR_DDG_EXTRACTOR, FUNCTIONS_ONLY_FOR_DDG_EXTRACTOR_CA } from '../constants/extractor'
import { isCa, isTj } from './ca'
import { checkAbort } from './abordTimeout'
import { getWorkingDaysFromIndispos, searchAgentIndisposWithIndexes } from './indisponibilities'
import {
  comparerDatesJourMoisAnnee,
  estApresJourMoisAnnee,
  formatDate,
  getWorkingDaysCount,
  normalizeDate,
  setTimeToMidDay,
  timeOr,
  today,
} from '../utils/date'
import { fixDecimal } from './number'
import { fillMissingContentieux, isSpecificContentieux } from './referentiel'
/**
 * Tri par catégorie et par fonction
 * @param {*} a
 * @param {*} b
 * @returns boolean
 */
export function sortByCatAndFct(a, b) {
  if (a['Catégorie'] === b['Catégorie']) {
    return a.Fonction < b.Fonction ? -1 : 1
  } else {
    return a['Catégorie'] > b['Catégorie'] ? -1 : 1
  }
}

/**
 * Créer un objet avec pour propriété la liste de contentieux passée en paramètre
 * @param {*} flatReferentielsList
 * @returns
 */
export function emptyRefObj(flatReferentielsList) {
  let obj = { ...JSON.parse(JSON.stringify({})) }
  flatReferentielsList.map((referentiel) => {
    if (referentiel.childrens !== undefined) {
      obj[getExcelLabel(referentiel, true)] = 0
    } else obj[getExcelLabel(referentiel, false)] = 0
  })
  return obj
}

/**
 * Génére le label utilisé dans l'entête de l'export excel
 * @param {*} referentiel
 * @param {*} isTotal
 * @returns
 */
export const getExcelLabel = (referentiel, isTotal) => {
  if (isTotal) return referentiel.code_import.toUpperCase() + ' TOTAL ' + referentiel.label.toUpperCase()
  else return referentiel.code_import.toUpperCase() + ' ' + referentiel.label.toUpperCase()
}

/**
 * Return a flat list with Contentieux and Sous-Contentieux at the same level
 * @param {*} allReferentiels
 * @returns
 */
export const flatListOfContentieuxAndSousContentieux = (allReferentiels) => {
  for (let i = 0; i < allReferentiels.length; i++) {
    if (allReferentiels[i].childrens) {
      for (let y = allReferentiels[i].childrens.length - 1; y >= 0; y--) {
        allReferentiels.splice(i + 1, 0, allReferentiels[i].childrens[y])
      }
    }
  }
  return allReferentiels
}

/**
 * Retourne une liste "aplatie" (parent + enfants à la suite)
 * @param {{ id: number|string, label: string, childrens?: any[] }[]} flatReferentiel
 * @returns {{ flatReferentiel: any[], ctxL3: (number|string)[], indispoL3: number|string|null }}
 */
export const createFlatReferentiel = (flatReferentiel) => {
  const flat = []
  const ctxL3 = []
  let indispoL3 = null

  for (let i = 0; i < flatReferentiel.length; i++) {
    const node = flatReferentiel[i]

    flat.push(node)
    ctxL3.push(node.id)
    if (node.label === INDISPO_L3) indispoL3 = node.id

    const children = node.childrens
    if (children && children.length) {
      for (let y = 0; y < children.length; y++) {
        flat.push(children[y])
      }
    }
  }

  return { flatReferentiel: flat, ctxL3, indispoL3 }
}

/**
 * Calcule des d'ETP
 * @param {*} etpAffected
 * @param {*} referentiel
 * @returns objet d'ETP
 */
export const countEtp = (etpAffected, referentiel) => {
  let counterEtpTotal = 0
  let counterEtpSubTotal = 0
  let counterIndispo = 0
  let counterReelEtp = 0

  Object.keys(etpAffected).map((key) => {
    if (referentiel.childrens !== undefined) {
      counterEtpTotal += etpAffected[key].etpt
      counterReelEtp = counterReelEtp < etpAffected[key].reelEtp ? etpAffected[key].reelEtp : counterReelEtp
    } else {
      counterEtpSubTotal += etpAffected[key].etpt
      counterIndispo += etpAffected[key].indispo
    }
  })

  return {
    counterEtpTotal,
    counterEtpSubTotal,
    counterIndispo,
    counterReelEtp,
  }
}

/**
 * Ajout d'une ligne faisant la somme des ETP totals dans notre data set
 * @param {*} data
 * @param {*} selectedCategory
 * @returns data object
 */
export const addSumLine = (data, selectedCategory) => {
  if (selectedCategory !== 'tous' && data.length !== 0) {
    let headerSum = new Object({})
    Object.keys(data[0]).map((key) => {
      const sum = sumBy(data, key)
      headerSum[key] =
        typeof sum === 'string' || ['Numéro A-JUST', 'Ecart -> à contrôler', 'Matricule', 'TPROX', "Date d'arrivée", 'Date de départ'].includes(key) ? '' : sum
      if (key === 'Date de départ') headerSum[key] = 'SOMME'
    })
    data.push(headerSum)
  }
  return data
}

/**
 * Calcule la taille que doit faire la colonne sur excel en fonction de la taille du label de l'entête
 * @param {*} json
 * @returns object
 */
export const autofitColumns = (json, firstTab = false, len = 10) => {
  if (json && json.length !== 0) {
    const jsonKeys = Object.keys(json[0])

    let objectMaxLength = []
    for (let i = 0; i < json.length; i++) {
      let value = json[i]
      for (let j = 0; j < jsonKeys.length; j++) {
        if (typeof value[jsonKeys[j]] == 'number') {
          objectMaxLength[j] = 10
        } else {
          const l = value[jsonKeys[j]] ? value[jsonKeys[j]].length : 0
          objectMaxLength[j] = objectMaxLength[j] >= l ? objectMaxLength[j] : l
        }
      }

      let key = jsonKeys
      for (let j = 0; j < key.length; j++) {
        objectMaxLength[j] = objectMaxLength[j] >= key[j].length ? objectMaxLength[j] : key[j].length + 1.5
      }
    }

    const wscols = objectMaxLength.map((w) => {
      return { width: w }
    })

    if (firstTab)
      return wscols.map((w, index) => {
        if (index > len) return { width: 27 }
        else return { width: w.width }
      })

    return wscols
  } else return []
}

/**
 * Remplace les 0 par des _ dans un dataset
 * @param {*} data
 * @returns data set
 */
export const replaceZeroByDash = (data) => {
  for (let i = 0; i < data.length; i++) {
    Object.keys(data[i]).forEach((key) => {
      if (data[i][key] === 0) {
        data[i][key] = '-'
      }
    })
  }
  return data
}

/**
 * Retourne null si 0
 * @param {*} value
 * @returns value
 */
export const replaceIfZero = (value) => {
  return value === 0 ? null : value
}

export const getViewModel = async (params) => {
  const keys1 = params.onglet1.values != null && params.onglet1.values.length ? Object.keys(params.onglet1.values[0]) : []
  let keys2 = params.onglet2.values != null && params.onglet2.values.length ? Object.keys(params.onglet2.values[0]) : []

  if (isCa()) {
    keys2 = keys2.map((x) => (x === '14. TOTAL INDISPONIBILITÉ' ? "14. TOTAL des INDISPONIBILITÉS relevant de l'action 99" : x))

    keys2 = keys2.filter((x) => !['14.2. COMPTE ÉPARGNE TEMPS', '12.2. COMPTE ÉPARGNE TEMPS'].includes(x))
  } else {
    keys2 = keys2.map((x) => (x === '12. TOTAL INDISPONIBILITÉ' ? "12. TOTAL des INDISPONIBILITÉS relevant de l'action 99" : x))
  }

  const tgilist = [...params.allJuridiction].filter((x) => x.type === 'TGI').map((x) => x.tprox)
  const tpxlist = [...params.allJuridiction].filter((x) => x.type === 'TPRX').map((x) => x.tprox)
  const cphlist = [...params.allJuridiction].filter((x) => x.type === 'CPH').map((x) => x.tprox)

  let uniqueJur = params.tproxs.map((t) => t.tprox)
  const uniqueCity = uniqueJur.map((x) => {
    const [first, rest] = x.split(/\s+(.*)/)
    return rest
  })
  const isolatedCPH = cphlist.filter((x) => {
    const [first, rest] = x.split(/\s+(.*)/)
    if (rest.length && uniqueCity.includes(rest)) return false
    else return true
  })
  uniqueJur = [...uniqueJur, ...isolatedCPH]
  const uniqueJurIndex = await uniqueJur.map((value, index) => [value, index])
  const tProximite = ['"' + (await uniqueJur.join(',').replaceAll("'", '').replaceAll('(', '').replaceAll(')', '')) + '"']
  let agregat = params.onglet2.excelRef.filter((x) => !['14.2. COMPTE ÉPARGNE TEMPS', '12.2. COMPTE ÉPARGNE TEMPS'].includes(x.sub))

  agregat = agregat.map((x) => {
    if (x.sub === '14.13. DÉLÉGATION TJ' && isCa()) {
      return {
        ...x,
        global: '14.13. DÉLÉGATION TJ',
        global1: 'DÉLÉGATION TJ',
        sub: null,
        sub1: null,
      }
    }

    if (x.global === '12. TOTAL INDISPONIBILITÉ' && isTj())
      return {
        ...x,
        global: "12. TOTAL des INDISPONIBILITÉS relevant de l'action 99",
        global1: "12. TOTAL des INDISPONIBILITÉS relevant de l'action 99",
        sub1: x.sub,
      }

    if (x.global === '14. TOTAL INDISPONIBILITÉ' && isCa())
      return {
        ...x,
        global: "14. TOTAL des INDISPONIBILITÉS relevant de l'action 99",
        global1: "14. TOTAL des INDISPONIBILITÉS relevant de l'action 99",
        sub1: x.sub,
      }

    if (x.global === 'TOTAL absentéisme réintégré (CMO + Congé maternité + ASA + Autre absentéisme + CET < 30 jours)' && isTj())
      return {
        ...x,
        global1: "13. TOTAL des INDISPONIBILITÉS relevant de l'absentéisme (réintégrés dans les valeurs des rubriques et sous-rubriques)",
        sub1: x.sub,
      }

    if (x.global === 'TOTAL absentéisme réintégré (CMO + Congé maternité + ASA + Autre absentéisme + CET < 30 jours)' && isCa())
      return {
        ...x,
        global1: "15. TOTAL absentéisme réintégré (CMO + Congé maternité + ASA + Autre absentéisme + CET < 30 jours)",
        sub1: x.sub,
      }

    return { ...x, sub1: x.sub, global1: x.global }
  })

  const index = agregat.findIndex((item) => item.global === '14.13. DÉLÉGATION TJ')

  if (index !== -1) {
    const [element] = agregat.splice(index, 1) // Retire l'élément du tableau
    agregat.push(element) // Ajoute l'élément à la fin
  }

  return {
    ongletLogs: params.ongletLogs,
    tgilist,
    tpxlist,
    cphlist,
    uniqueJur,
    uniqueJurIndex,
    tProximite,
    arrondissementExport: params.arrondissementExport ?? null,
    isolatedCPH,
    agregat,
    referentiel: params.referentiels.map((x) => {
      return {
        ...x,
        childrens: [
          ...x.childrens.map((y) => {
            return y.label
          }),
        ],
      }
    }),
    arrondissement: uniqueJur[0],
    subtitles: [...Array(keys1.length > 6 ? keys1.length - 6 : 0)],
    days: keys1,
    stats: {
      ...params.onglet1.values.map((item) => {
        return { actions: Object.keys(item).map((key) => item[key]) }
      }),
    },
    subtitles1: [...Array(keys1.length > 6 ? keys2.length - 6 : 0)],
    days1: keys2,
    stats1: {
      ...params.onglet2.values.map((item) => {
        return { actions: Object.keys(item).map((key) => item[key]) }
      }),
    },
  }
}

export function buildExcelRef(flatReferentielsList) {
  const absenteismeList = []

  const formatedExcelList = flatReferentielsList
    .filter((elem) => {
      if (!ABSENTEISME_LABELS.includes(elem.label)) return true
      absenteismeList.push(elem)
      return false
    })
    .map((x) => {
      return x.childrens !== undefined ? { global: getExcelLabel(x, true), sub: null } : { global: null, sub: getExcelLabel(x, false) }
    })

  const excelRef = [
    {
      global: null,
      sub: 'ETPT sur la période absentéisme non déduit (hors action 99)',
    },
    { global: null, sub: 'Temps ventilés sur la période (hors action 99)' },
    ...formatedExcelList,
    { global: null, sub: 'CET > 30 jours' },
    {
      global: 'TOTAL absentéisme réintégré (CMO + Congé maternité + ASA + Autre absentéisme + CET < 30 jours)',
      sub: null,
    },
    { global: null, sub: 'CET < 30 jours' },
    ...absenteismeList.map((y) => {
      return { global: null, sub: getExcelLabel(y, false) }
    }),
  ]

  return excelRef
}

export const getJuridictionData = async (models, juridictions) => {
  const list = Array.isArray(juridictions) ? juridictions : [juridictions]
  const labels = [...new Set(list.map((juridiction) => (typeof juridiction === 'string' ? juridiction : juridiction?.label || '').toUpperCase()).filter(Boolean))]

  const data = await Promise.all(
    labels.map(async (label) => {
      let tproxs = (await models.TJ.getByTj(label, {}, { type: 'TPRX' })).map((t) => ({
        id: t.id,
        tj: t.tj,
        tprox: t.tprox,
      }))

      if (tproxs.length === 0) {
        tproxs = [{ id: 0, tj: label, tprox: label }]
      }

      const allJuridiction = (await models.TJ.getByTj(label, {}, {})).map((t) => ({
        id: t.id,
        tj: t.tj,
        tprox: t.tprox,
        type: t.type,
      }))

      return { tproxs, allJuridiction }
    }),
  )

  return {
    tproxs: uniqBy(data.flatMap((item) => item.tproxs), 'tprox'),
    allJuridiction: uniqBy(data.flatMap((item) => item.allJuridiction), 'id'),
  }
}

export const formatFunctions = async (functionList) => {
  const constantsArray = isCa() ? FUNCTIONS_ONLY_FOR_DDG_EXTRACTOR_CA : FUNCTIONS_ONLY_FOR_DDG_EXTRACTOR
  let list = [...functionList, ...constantsArray]

  // Filter out 'Att. J JLD' (without PÉNAL) as it should not appear in dropdowns
  list = list.filter((fct) => fct.code !== 'Att. J JLD')

  list = list.map((fct) => {
    return { CONCAT: fct['category_label'] + fct['code'], ...fct }
  })

  return orderBy(list, ['category_label', 'rank', 'code'], ['desc', 'asc', 'asc'])
}

// tolérance typique pour tes données : 1e-4
const TOL = 1e-4 + Number.EPSILON

// Retourne `a` si |a - b| ≤ TOL, sinon `undefined`
function returnAIfClose(a, b, tol = TOL) {
  const d = a - b // 1 soustraction
  return (d < 0 ? -d : d) <= tol // abs sans appel de fonction
    ? a
    : b
}

export const getObjectKeys = async (array) => {
  if (array.length === 0) return []
  return Object.keys(array[0])
}

export const deplacerClefALaFin = (obj, clef) => {
  if (obj.hasOwnProperty(clef)) {
    const valeur = obj[clef] // Sauvegarde la valeur
    delete obj[clef] // Supprime la clé
    obj[clef] = valeur // Réinsère la clé à la fin
  }
  return obj
}

export const getAndDeleteAbsenteisme = (obj, labels, delegation = false) => {
  let absDetails = {}
  labels.map((label) => {
    if (obj.hasOwnProperty(label)) {
      const valeur = obj[label] // Sauvegarde la valeur
      delete obj[label] // Supprime la clé
      absDetails[label] = valeur
    }
  })

  if (delegation === true) return { refObj: obj, delegation: absDetails }
  else return { refObj: obj, absenteismeDetails: absDetails }
}

const activityBackupId = (activity, human) => {
  const id = activity?.backupId ?? activity?.backup?.id
  if (id == null || id === '') return Number(human.backupId)
  return Number(id)
}

const activityContentieuxId = (activity) => {
  const id = activity?.contentieux?.id ?? activity?.referentielId
  if (id == null || id === '') return null
  return Number(id)
}

/**
 * Enfant de contentieux → id de son parent de tête.
 * La saisie enregistre les deux : le total (parent) et chaque ligne (enfant).
 * @param {Array<{ id: number, childrens?: Array<{ id: number }> }>} referentiels
 * @returns {Map<number, number>}
 */
export function contentieuxChildToParent(referentiels) {
  const map = new Map()
  for (const node of referentiels || []) {
    const parentId = Number(node?.id)
    if (!parentId) continue
    for (const child of node.childrens || []) {
      const childId = Number(child?.id)
      if (childId) map.set(childId, parentId)
    }
  }
  return map
}

/**
 * Part de l'ETP d'une situation pour un lieu (backup), export Excel template4.
 *
 * Une situation ventilée en même temps sur deux lieux ne doit pas compter 1 ETPT
 * sur chacun. Exemple : ETP 1, 60 % sur le lieu 1 et 40 % sur le lieu 2
 * → 0,6 et 0,4. Un seul lieu dans la situation : l'ETP reste entier.
 * Aucune ventilation : l'ETP reste entier sur le lieu d'accueil, 0 ailleurs.
 *
 * Le ratio porte sur la somme des pourcentages par backup, pas sur le nombre de lieux.
 * Un sous-contentieux dont le parent est déjà ventilé sur le même lieu n'entre pas
 * dans cette somme : son temps est déjà dans le pourcentage du parent. Sinon
 * « Autres » à 10 % et sa ligne de soutien à 10 % font 110 % et ouvrent un écart.
 * Une ligne sans parent sur ce lieu continue de compter.
 * Ce ratio ne doit pas être recalculé dans generateStableHRPeriods : le générateur
 * de périodes est commun au reste de l'application et lit l'ETP déjà réduit.
 * @param {Map<number, number>} childToParent
 */
const situationEtpShare = (situation, backupId, human, childToParent = new Map()) => {
  const selected = Number(backupId)
  const contentieuxByBackup = new Map()
  for (const activity of situation.activities || []) {
    if (!Number(activity.percent)) continue
    const id = activityBackupId(activity, human)
    const contentieuxId = activityContentieuxId(activity)
    if (!contentieuxByBackup.has(id)) contentieuxByBackup.set(id, new Set())
    if (contentieuxId) contentieuxByBackup.get(id).add(contentieuxId)
  }

  const byBackup = new Map()
  for (const activity of situation.activities || []) {
    const id = activityBackupId(activity, human)
    const contentieuxId = activityContentieuxId(activity)
    const parentId = contentieuxId ? childToParent.get(contentieuxId) : null
    if (parentId && contentieuxByBackup.get(id)?.has(parentId)) continue
    byBackup.set(id, (byBackup.get(id) || 0) + (Number(activity.percent) || 0))
  }

  const localSum = byBackup.get(selected) || 0
  if (byBackup.size <= 1) {
    const scale = byBackup.size === 0 ? (Number(human.backupId) === selected ? 1 : 0) : byBackup.has(selected) ? 1 : 0
    return { scale, localSum, backupCount: byBackup.size }
  }

  const total = [...byBackup.values()].reduce((sum, value) => sum + value, 0)
  return { scale: total ? localSum / total : 0, localSum, backupCount: byBackup.size }
}

/**
 * Copie d'une situation limitée à un lieu.
 * Les activités des autres lieux sont retirées, et leur part d'ETP aussi :
 * la colonne « ETPT sur la période » vient de situation.etp, pas de la somme
 * des pourcentages. Sans cette réduction, un agent coupé en deux sites sort à 1.
 *
 * Les pourcentages restants sont ramenés à 100 % de la part locale, pour que
 * les colonnes de contentieux pèsent comme avant, mais sur l'ETP déjà réduit.
 * L'absentéisme n'est pas mis à l'échelle ici : il est soustrait ensuite de cet ETP.
 */
const filterSituationsByBackup = (human, backupId, childToParent) => {
  const selected = Number(backupId)
  return (human.situations || []).map((situation) => {
    const { scale, localSum, backupCount } = situationEtpShare(situation, selected, human, childToParent)
    const activities = (situation.activities || [])
      .filter((activity) => activityBackupId(activity, human) === selected)
      .map((activity) => {
        if (backupCount <= 1 || !localSum) return activity
        return { ...activity, percent: ((Number(activity.percent) || 0) / localSum) * 100 }
      })

    return {
      ...situation,
      etp: scale === 1 ? situation.etp : (Number(situation.etp) || 0) * scale,
      activities,
    }
  })
}

/**
 * Prépare les fiches de l'extracteur d'effectifs (template4, filter-list-new).
 *
 * Groupe (plusieurs backupIds) : une ligne par lieu où la fiche est présente
 * (accueil ou ventilation). Un agent sur deux lieux en même temps apparaît
 * donc deux fois, chaque ligne avec sa part d'ETPT.
 * Un seul backupId : une seule ligne, limitée à ce lieu. Ne pas laisser la
 * fiche entière, sinon l'ETPT du lieu sélectionné reste à 1.
 *
 * Le prorata vit uniquement ici (via filterSituationsByBackup), jamais dans
 * le calcul de périodes. Les index sont construits après : les copies d'une
 * même fiche ont un indexId distinct (`id:backupId`) pour ne pas fusionner.
 * @param {Array} hr fiches entières, ventilations de tous les lieux comprises
 * @param {number[]} backupIds lieux demandés, dans l'ordre d'affichage
 * @param {Map<number, string>} labelsByBackupId
 * @param {Map<number, number>} childToParent sous-contentieux → contentieux de tête
 */
export function expandHrByBackup(hr, backupIds, labelsByBackupId = new Map(), childToParent = new Map()) {
  const order = (backupIds || []).map((id) => Number(id))
  const selected = new Set(order)

  return hr.flatMap((human) => {
    const touched = new Set()
    const home = Number(human.backupId)
    if (selected.has(home)) touched.add(home)

    for (const situation of human.situations || []) {
      for (const activity of situation.activities || []) {
        const activityBackup = activityBackupId(activity, human)
        if (selected.has(activityBackup)) touched.add(activityBackup)
      }
    }

    const presentOn = order.filter((id) => touched.has(id))
    if (presentOn.length <= 1) {
      const id = presentOn[0] ?? home
      return [
        {
          ...human,
          backupId: id,
          juridiction: human.juridiction || labelsByBackupId.get(id) || null,
          situations: filterSituationsByBackup(human, id, childToParent),
        },
      ]
    }

    return presentOn.map((id) => ({
      ...human,
      indexId: `${human.id}:${id}`,
      backupId: id,
      juridiction: labelsByBackupId.get(id) || human.juridiction,
      situations: filterSituationsByBackup(human, id, childToParent),
    }))
  })
}

/**
 * Découpe les fiches comme l'extracteur d'effectifs : une ligne par lieu,
 * ETPT au prorata, sous-contentieux non compté deux fois.
 * @param {*} models
 * @param {number} backupId lieu ou groupe (négatif) demandé
 * @param {number[]} backupIds lieux accessibles déjà résolus
 * @param {Array} hr agents des lieux demandés
 * @param {Array} ventilatedFromElsewhere agents rattachés ailleurs, ventilés sur ces lieux
 * @param {Map<number, number>} childToParent
 * @returns {Promise<{ missing?: 'group'|'juridiction', hr: Array, juridictionName: string, arrondissementName: string, juridictions: Array }>}
 */
export async function expandHrForScope(models, backupId, backupIds, hr, ventilatedFromElsewhere, childToParent) {
  if (Number(backupId) < 0) {
    const group = await models.Groups.findById(Number(backupId) * -1)
    if (!group) return { missing: 'group', hr: [], juridictionName: '', arrondissementName: '', juridictions: [] }

    const juridictions = await models.HRBackups.findAll({
      attributes: ['id', 'label'],
      where: { id: backupIds },
      order: [
        ['group_id_rank', 'ASC'],
        ['label', 'ASC'],
      ],
      raw: true,
    })
    const juridictionsByBackupId = new Map(juridictions.map((juridiction) => [Number(juridiction.id), juridiction.label]))

    return {
      hr: expandHrByBackup(
        hr.concat(ventilatedFromElsewhere),
        juridictions.map((juridiction) => juridiction.id),
        juridictionsByBackupId,
        childToParent,
      ),
      juridictionName: group.label,
      arrondissementName: group.label,
      juridictions,
    }
  }

  const hrBackup = await models.HRBackups.findById(backupId)
  if (!hrBackup) return { missing: 'juridiction', hr: [], juridictionName: '', arrondissementName: '', juridictions: [] }

  const juridictionName = typeof hrBackup === 'string' ? hrBackup : hrBackup.label
  const group = await models.Groups.getGroupsByBackupId(backupId)
  const selectedBackupId = Number(backupId)
  const peopleById = new Map()
  for (const person of hr.concat(ventilatedFromElsewhere)) {
    const id = Number(person?.id)
    if (!id || peopleById.has(id)) continue
    peopleById.set(id, person)
  }

  return {
    hr: expandHrByBackup([...peopleById.values()], [selectedBackupId], new Map([[selectedBackupId, juridictionName]]), childToParent).map(
      (person) => {
        const homeBackupId = Number(peopleById.get(Number(person.id))?.backupId)
        if (homeBackupId === selectedBackupId) return person
        return { ...person, juridiction: juridictionName }
      },
    ),
    juridictionName,
    arrondissementName: group?.label ?? '',
    juridictions: [juridictionName],
  }
}

export function fillAgentData(human, pData, etpts, filledReferentiel, flatReferentiel, isJirs, juridictionName, arrondissementName) {
  const filledVentilations = mapIdToLabelObject(filledReferentiel, flatReferentiel)

  return {
    ['Réf.']: String(human.id),
    ...(isCa() ? { Juridiction: juridictionName } : { Arrondissement: arrondissementName }),
    Nom: human.lastName,
    Prénom: human.firstName,
    Matricule: human.matricule,
    Catégorie: pData.category,
    Fonction: pData.fonction,
    ['Fonction recodée']: null,
    ...(isCa() ? { ['_']: null } : { TJCPH: null }),
    ...(isCa() ? { ['__']: null } : { Juridiction: null }),
    Jirs: isJirs ? 'x' : '',
    ["Date d'arrivée"]: human.dateStart === null ? null : setTimeToMidDay(human.dateStart).toISOString().split('T')[0],
    ['Date de départ']: human.dateEnd === null ? null : setTimeToMidDay(human.dateEnd).toISOString().split('T')[0],
    ['ETPT sur la période (absentéisme et action 99 déduits)']: etpts.realEtp,
    ['Temps ventilés sur la période (absentéisme et action 99 déduits)']: etpts.effectiveEtp ?? 0,
    ...filledVentilations,
    //METTRE DELEGATION TJ JUSTE AVANT LES INDISPOS...(isCa() ? delegation : {}),
  }
}

export function mapIdToLabelObject(m, refs, merge) {
  // 1) Index id -> label
  const idToLabel = Object.create(null)
  for (let i = 0, n = refs.length; i < n; i++) {
    const r = refs[i]
    // Clé stringifiée pour uniformiser string/number
    if (r.childrens && r.childrens.length) idToLabel[r.id] = r.code_import + ' TOTAL ' + toUpper(r.label)
    else idToLabel[r.id] = r.code_import + ' ' + toUpper(r.label)
  }

  // 2) Construire { label: value }
  const out = Object.create(null)
  for (const pair of m) {
    const id = pair[0]
    const value = pair[1]
    const label = idToLabel[id]
    if (label == null) continue // ignore les id inconnus

    if (merge && out[label] !== undefined) {
      out[label] = merge(out[label], value, id, label)
    } else {
      out[label] = value // par défaut : "dernier gagne"
    }
  }
  //console.log(out)
  return out
}

/**
 * Garde les humans dont la période chevauche [query.start, query.dateStop] (bornes incluses).
 */
export function filterHumansOverlappingWindow(humans, query) {
  return humans.filter((human) => !(normalizeDate(human.dateEnd) < normalizeDate(query.start) || normalizeDate(human.dateStart) > normalizeDate(query.end)))
}

// Predicate (chevauchement inclusif : présent même partiellement)
export const isHumanPresentOnInterval = (human, query) => {
  const qs = timeOr(query.start ?? query.dateStart, -Infinity)
  const qe = timeOr(query.end ?? query.dateStop, +Infinity)
  const hs = timeOr(human.dateStart, -Infinity)
  const he = timeOr(human.dateEnd, +Infinity)
  return he >= qs && hs <= qe && human.situations.length
}

function isolateAbsenteismeAndDelegation(obj) {
  if (!obj || typeof obj !== 'object') return { remaining: {}, absOrdered: {}, delegationEntry: null }

  const normalize = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()

  // Préparer une liste de tuples { key, value, nk } pour n'avoir qu'une normalization par clé
  const entries = Object.keys(obj).map((k) => ({ k, v: obj[k], nk: normalize(k) }))

  const absOrdered = {}
  const removed = new Set()

  // 1) extraire les absences selon ABSENTEISME_LABELS (ordre contrôlé par ABSENTEISME_LABELS)
  for (const label of ABSENTEISME_LABELS) {
    const nl = normalize(label)
    // récupérer les clés correspondantes non encore retirées
    const matches = entries.filter((e) => !removed.has(e.k) && e.nk.includes(nl)).sort((a, b) => a.k.localeCompare(b.k, 'fr'))
    for (const m of matches) {
      absOrdered[m.k] = m.v
      removed.add(m.k)
    }
  }

  // 3) délégation TJ (matching insensible à casse/accents)
  const ndel = normalize(DELEGATION_TJ)
  const delegationEntryKey = entries.find((e) => !removed.has(e.k) && (e.nk.includes(ndel) || e.nk.includes('delegation tj')))
  let delegationEntry = null
  if (delegationEntryKey) {
    delegationEntry = { [delegationEntryKey.k]: delegationEntryKey.v }
    removed.add(delegationEntryKey.k)
  }

  // remaining : reconstruire en conservant l'ordre d'origine pour les clés non retirées
  const remaining = {}
  for (const e of entries) {
    if (!removed.has(e.k)) remaining[e.k] = e.v
  }

  return { remaining, absOrdered, delegationEntry }
}

export function fillAgentDataDdg(human, pData, abs, filledReferentiel, flatReferentiel, isJirs, juridictionName, logs, query, indispoL3, arrondissementName) {
  let filledVentilations = mapIdToLabelObject(filledReferentiel, flatReferentiel)
  filledVentilations = Object.fromEntries(
    Object.entries(filledVentilations).filter(([k]) => !['14.2. COMPTE ÉPARGNE TEMPS', '12.2. COMPTE ÉPARGNE TEMPS'].includes(k)),
  )
  if (human.juridiction && human.juridiction.length !== 0) human.juridiction = human.juridiction.replaceAll('TPR ', 'TPRX ')

  const { remaining, absOrdered, delegationEntry } = isolateAbsenteismeAndDelegation(filledVentilations)

  let gaps = null
  if (isCa()) {
    gaps = {
      ['Ecart CTX MINEURS → détails manquants, à rajouter dans A-JUST']: null,
      ['___']: null,
    }
  }
  if (isTj()) {
    gaps = {
      ['Ecart JE → détails manquants, à rajouter dans A-JUST']: null,
      ['Ecart JI → détails manquants, à rajouter dans A-JUST']: null,
    }
  }
  const agentDdg = {
    ['Réf.']: String(human.id),
    Arrondissement: isCa() ? juridictionName : arrondissementName,
    Jirs: isJirs ? 'x' : '',
    Juridiction: (human.juridiction || juridictionName).toUpperCase(),
    Nom: human.lastName,
    Prénom: human.firstName,
    Matricule: human.matricule,
    Catégorie: pData.category,
    Fonction: pData.fonction,
    ['Fonction recodée']: null,
    ['Code fonction par défaut']: pData.fonctionCategory,
    ['Fonction agrégat']: null,
    ['TJCPH']: null,
    ["Date d'arrivée"]: human.dateStart === null ? null : setTimeToMidDay(human.dateStart).toISOString().split('T')[0],
    ['Date de départ']: human.dateEnd === null ? null : setTimeToMidDay(human.dateEnd).toISOString().split('T')[0],
    ['ETPT sur la période absentéisme non déduit (hors action 99)']: abs.realEtp,
    ['Temps ventilés sur la période (hors action 99)']: abs.effectiveEtp ?? 0,
    ['Ecart → ventilations manquantes dans A-JUST']: abs.realEtp - abs.effectiveEtp,
    ...gaps,
    ...remaining, //...filledVentilations,
    ['CET > 30 jours']: abs.CET ?? 0,
    ['CET < 30 jours']: abs['CET<30'] ?? 0,
    ...absOrdered, // Mettre l'absenteisme ici
    ['TOTAL absentéisme réintégré (CMO + Congé maternité + ASA + Autre absentéisme + CET < 30 jours)']: abs.absenteisme ?? 0,
    ...delegationEntry, // Mettre la délégation TJ à la fin
    ['']: null,
    ['ETPT global sur la période (incluant absentéisme et action 99)']: abs.realEtp + (filledReferentiel.get(indispoL3) ?? 0),
  }

  logs.push(
    buildEmptyLogEntry(human, pData, abs.absenteisme, filledVentilations, filledReferentiel.get(indispoL3) ?? null, abs.realEtp, abs.effectiveEtp, true),
  )
  return { agentDdg, logs }
}

export function generateOnglets({
  hr,
  query,
  indexes,
  periodsByDate,
  emptyFlatMapReferentiel,
  mapRefIdsToLabels,
  ctxL3,
  indispoL3,
  CETId,
  flatReferentiel,
  isJirs,
  juridictionName,
  arrondissementName,
  logs, // la fonction continue d'alimenter les logs (effet conservé)
}) {
  let onglet1 = new Array()
  let onglet2 = new Array()
  hr.forEach((human) => {
    let etpts = { realEtp: null, effectiveEtp: null }
    let pData = { category: null, fonction: null, fonctionCategory: null }
    let abs = { realEtp: null, effectiveEtp: null, absenteisme: null, 'CET<30': null, CET: null } // absTotal sur toute la période pour 1 agent, effectiveEtp etp ventillé

    let tmpAjustFlatMapReferentiel = cloneDeep(emptyFlatMapReferentiel)
    let tmpDdgFlatMapReferentiel = cloneDeep(emptyFlatMapReferentiel)

    const agentKey = human.indexId ?? human.id
    const requestIndispo = searchAgentIndisposWithIndexes(indexes, query.start, query.end, agentKey, CETId)
    const totalCETWorkingDays = getWorkingDaysFromIndispos(requestIndispo)
    const CETLessThan30days = totalCETWorkingDays <= 30
    const absLabels = [...ABSENTEISME_LABELS, ...(CETLessThan30days ? [CET_LABEL] : [])]
    const absMap = new Set(absLabels)

    //Récupération des ids des segments d'un agent
    const segments = indexes.agentIndex.get(agentKey)

    if (segments && segments.length) {
      //Filtrer parmis toutes les périodes celles de l'agent pour avoir les détails de chaque segment
      const filteredPeriods = periodsByDate.filter((period) => segments.includes(period.periodId))
      const nbOfWorkingDaysQuery = getWorkingDaysCount(query.start, query.end)

      // ajouter dans `logs` un "segment vide" si le 1er segment commence après le début de la requête
      logs = pushMissingSegmentLog({
        filteredPeriods,
        human,
        query,
        nbOfWorkingDaysQuery,
        logs,
        totalCETWorkingDays,
        emptyFlatMapReferentiel,
        indispoL3,
        pData,
      })

      // Pour chaque période stable
      filteredPeriods.forEach((period) => {
        const periodStart = Math.max(today(period.start), today(query.start)) // Ajustement des dates en fonction de l'intervalle de requête
        const periodEnd = Math.min(today(period.end), today(query.end))
        const workingDays = getWorkingDaysCount(periodStart, periodEnd) // Nombre de jours ouvrés dans la période ajustée
        const hrEndDate = human?.dateEnd == null ? Infinity : today(human.dateEnd) // Ajustement de la date de fin
        const periodDetails = indexes.periodsDatabase.get(period.periodId) // Récupère le segment avec indispo
        let log = cloneDeep({ ventilations: [], indisponibilites: [] })
        let logAccVentilation = 0
        let logAccIndip = 0
        let logAccAction99Ddg = 0
        let currentAbsEffectiveEtp = 0 // Effective ETP du segment avec abs réintégré
        let totalIndispoRate = 0
        let absOnPeriod = 0

        // Exclure les période après un départ
        if (human?.dateEnd && (comparerDatesJourMoisAnnee(today(period.start, 1), hrEndDate) || estApresJourMoisAnnee(today(period.start), hrEndDate))) {
          return
        }

        let currentEffectiveAbs = 0 // Total absentéisme effectif sur la période 0.9*3jours/522 + 0.1*3jours/522
        //Absentéisme
        if (periodDetails.indisponibilities.length) {
          totalIndispoRate = periodDetails.indisponibilities.reduce((s, i) => s + (i.percent || 0) / 100, 0) // somme des indispos
          const R = totalIndispoRate
          const E = period.etp
          const alpha = R > E ? E / R : 1 // règle proportionnelle universelle

          currentEffectiveAbs = periodDetails.indisponibilities.reduce((sum, i) => {
            const rate = ((i.percent || 0) / 100) * alpha
            //console.log('indispo final', rate)
            return absMap.has(i?.contentieux.label) ? sum + rate : sum
          }, 0)

          absOnPeriod = (currentEffectiveAbs * workingDays) / nbOfWorkingDaysQuery
          //console.log(absOnPeriod)
          abs.absenteisme = (abs.absenteisme ?? 0) + absOnPeriod
        }
        currentAbsEffectiveEtp = currentEffectiveAbs + period.effectiveETP
        //Ventilations
        for (const activityId of period.activityIds.keys()) {
          const activityPercentage = period.activityIds.get(activityId) || 0
          const effectiveETP = period.effectiveETP * (activityPercentage / 100)
          const effectiveETPDdg = currentAbsEffectiveEtp * (activityPercentage / 100)

          let contentieux = (effectiveETP * workingDays) / nbOfWorkingDaysQuery
          let contentieuxDdg = (effectiveETPDdg * workingDays) / nbOfWorkingDaysQuery
          if (activityId !== indispoL3) {
            log.ventilations.push({ ctx: mapRefIdsToLabels.get(String(activityId)), value: contentieuxDdg })
            tmpAjustFlatMapReferentiel.set(activityId, (tmpAjustFlatMapReferentiel.get(activityId) ?? 0) + contentieux)
            tmpDdgFlatMapReferentiel.set(activityId, (tmpDdgFlatMapReferentiel.get(activityId) ?? 0) + contentieuxDdg)
            if (ctxL3.includes(activityId)) {
              logAccVentilation += contentieuxDdg
              etpts.effectiveEtp = (etpts.effectiveEtp ?? 0) + contentieux
              abs.effectiveEtp = (abs.effectiveEtp ?? 0) + contentieuxDdg
            }
          }
        }

        //ETP total sur la periode de requete
        etpts.realEtp = (etpts.realEtp ?? 0) + ((period.effectiveETP ?? 0) * workingDays) / nbOfWorkingDaysQuery
        abs.realEtp = (abs.realEtp ?? 0) + ((currentAbsEffectiveEtp ?? 0) * workingDays) / nbOfWorkingDaysQuery

        //Indisponibilités
        if (periodDetails.indisponibilities.length) {
          // RÈGLE PROPORTIONNELLE
          const R = totalIndispoRate
          const E = period.etp
          const alpha = R > E ? E / R : 1
          periodDetails.indisponibilities.forEach((indispo) => {
            let indispoPercentage = indispo.percent / 100
            const periodStart = Math.max(today(indispo.dateStart), today(period.start), today(query.start), today(human.dateStart))
            const periodEnd = Math.min(today(indispo.dateStop ?? period.end), today(period.end), today(query.end), hrEndDate)
            const workingDays = getWorkingDaysCount(periodStart, periodEnd)
            const indisponibilite = (indispoPercentage * workingDays) / nbOfWorkingDaysQuery
            const ddgIndisponibilite = indisponibilite * alpha

            if (indispo.contentieux.label !== DELEGATION_TJ) {
              logAccIndip += indisponibilite * alpha
              tmpAjustFlatMapReferentiel.set(indispoL3, (tmpAjustFlatMapReferentiel.get(indispoL3) ?? 0) + indisponibilite * alpha)
            }
            if (indispo.contentieux.label !== INDISPO_L3) {
              log.indisponibilites.push({ ctx: indispo.contentieux.label, value: ddgIndisponibilite })
              tmpAjustFlatMapReferentiel.set(indispo.contentieux.id, (tmpAjustFlatMapReferentiel.get(indispo.contentieux.id) ?? 0) + indisponibilite * alpha)
              tmpDdgFlatMapReferentiel.set(indispo.contentieux.id, (tmpDdgFlatMapReferentiel.get(indispo.contentieux.id) ?? 0) + ddgIndisponibilite)
            }
            if (![INDISPO_L3, DELEGATION_TJ, ...absLabels].includes(indispo.contentieux.label)) {
              log.indisponibilites.push({ ctx: 'TOTAL INDISPONIBILITÉS', value: ddgIndisponibilite })
              logAccAction99Ddg += ddgIndisponibilite
              tmpDdgFlatMapReferentiel.set(indispoL3, (tmpDdgFlatMapReferentiel.get(indispoL3) ?? 0) + ddgIndisponibilite)
            }
          })
        }

        //Human details
        pData.category = periodDetails.category?.label ?? pData.category
        pData.fonction = periodDetails.fonction?.code ?? pData.fonction
        pData.fonctionCategory = periodDetails.fonction?.category_detail ?? pData.fonction

        //Add logs
        if (workingDays !== 0)
          logs.push(
            buildLogEntry({
              human,
              pData,
              periodStart,
              periodEnd,
              nbOfWorkingDaysQuery,
              workingDays,
              period,
              totalIndispoRate,
              logAccIndip,
              totalCETWorkingDays,
              absOnPeriod,
              indispoL3: logAccAction99Ddg,
              currentAbsEffectiveEtp,
              logAccVentilation,
              log,
            }),
          )
      })

      if (filteredPeriods.length === 0) {
        // ajouter dans `logs` un "segment vide" si l'agent n'a pas de période stable sur la requête
        logs.push(buildEmptyLogEntry(human))
      }
    }

    //CET
    if (!abs.absenteisme && tmpDdgFlatMapReferentiel.get(CETId)) abs.CET = tmpDdgFlatMapReferentiel.get(CETId)
    else if (abs.absenteisme) {
      if (CETLessThan30days) {
        abs['CET<30'] = tmpDdgFlatMapReferentiel.get(CETId)
      } else {
        abs.CET = tmpDdgFlatMapReferentiel.get(CETId)
      }
      tmpDdgFlatMapReferentiel.delete(CETId)
    }

    let agent = fillAgentData(human, pData, etpts, tmpAjustFlatMapReferentiel, flatReferentiel, isJirs, juridictionName, arrondissementName)
    let resultDdg = fillAgentDataDdg(
      human,
      pData,
      abs,
      tmpDdgFlatMapReferentiel,
      flatReferentiel,
      isJirs,
      juridictionName,
      logs,
      query,
      indispoL3,
      arrondissementName,
    )
    let agentDdg = resultDdg.agentDdg
    logs = resultDdg.logs

    /**
    // Ajouter un formatage différent de l'extracteur DDG
    for (const [key, value] of Object.entries(agent)) {
      if (isNumber(value) && value !== 0) agent[key] = fixDecimal(value, 10000)
      if (key == 'ETPT sur la période (absentéisme et action 99 déduits)' && [undefined, null].includes(agent[key])) agent[key] = null
    }
    for (const [key, value] of Object.entries(agentDdg)) {
      if (isNumber(value) && value !== 0) agentDdg[key] = fixDecimal(value, 10000)
      if (key == 'ETPT sur la période (absentéisme et action 99 déduits)' && [undefined, null].includes(agentDdg[key])) agentDdg[key] = null
      if (key == 'Ecart → ventilations manquantes dans A-JUST' && [NaN, 0].includes(agentDdg[key])) agentDdg[key] = '-'
      if (key == 'TOTAL absentéisme réintégré (CMO + Congé maternité + Autre absentéisme  + CET < 30 jours)' && agentDdg[key] === null) agentDdg[key] = 0
    }
    */

    onglet1.push(agent)
    onglet2.push(agentDdg)
  })

  //logs.sort((a, b) => a.id - b.id || a.periodStart - b.periodStart)
  logs = orderBy(logs, ['id', 'periodStartTimestamp'], ['asc', 'desc'])

  return { onglet1, onglet2, ongletLogs: logs }
}

function formatCtxEntries(entries) {
  // Sépare par un point intercalé pour meilleure lisibilité
  return entries.map((x) => `${x.ctx} => ${fixDecimal(x.value, 1000)}`).join(' · ')
}

/**
 * Transforme un objet en une chaîne de caractères formatée pour le contexte des logs
 * @param {*} obj
 * @returns
 */
export function mapObjectToCtxString(obj) {
  if (!obj || typeof obj !== 'object') return ''
  return Object.entries(obj)
    .filter(([, v]) => v !== 0 && v !== null && v !== undefined)
    .map(([k, v]) => {
      const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'))
      const display = Number.isFinite(n) ? (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000)) : String(v)
      return `${k} => ${display}`
    })
    .join(' · ')
}

/**
 * Retourne une log entry ne contenant que l'id et le name (tout le reste null)
 * @param {{ id: any, firstName?: string, lastName?: string, matricule?: string }} human
 * @returns {Object}
 */
export function buildEmptyLogEntry(
  human,
  pData = null,
  absOnPeriod = null,
  tmpDdgFlatMapReferentiel = null,
  action99 = null,
  currentAbsEffectiveEtp = null,
  logAccVentilation = null,
  main = false,
) {
  return {
    id: human.id,
    name: `${human.firstName || ''} ${human.lastName || ''} ${human.matricule ?? ''}`.trim(),
    category: pData?.category || null,
    humanStart: human.dateStart ? formatDate(human.dateStart) : null,
    humanEnd: human.dateEnd ? formatDate(human.dateEnd) : null,
    periodStart: null, //query.start ? formatDate(query.start) : null,
    periodEnd: null, // query.end ? formatDate(query.end) : null,
    nbOfWorkingDaysQuery: null,
    workingDays: null,
    dayRate: null,
    filledEtp: null,
    queryEtpValue: null,
    totalIndispo: null,
    queryIndispoValue: null,
    cetDays: null,
    abs: absOnPeriod !== null && absOnPeriod !== 0 ? absOnPeriod : null,
    action99: action99 !== null && action99 !== 0 ? action99 : null,
    effectifEtp: currentAbsEffectiveEtp !== null ? (currentAbsEffectiveEtp ?? 0) : null,
    logAccVentilation: logAccVentilation !== null ? logAccVentilation : null,
    ctx: tmpDdgFlatMapReferentiel ? mapObjectToCtxString(tmpDdgFlatMapReferentiel) : null,
    periodStartTimestamp: null,
    main: main ? 'x' : '',
    etptGlobal: main ? currentAbsEffectiveEtp + (action99 || 0) : null,
  }
}

export function buildLogEntry({
  human,
  pData,
  periodStart,
  periodEnd,
  nbOfWorkingDaysQuery,
  workingDays,
  period,
  totalIndispoRate,
  logAccIndip,
  totalCETWorkingDays,
  absOnPeriod,
  indispoL3,
  currentAbsEffectiveEtp,
  logAccVentilation,
  log,
}) {
  return {
    id: human.id,
    name: `${human.firstName} ${human.lastName} ${human.matricule ?? ''}`,
    category: pData.category,
    humanStart: formatDate(human.dateStart),
    humanEnd: human.dateEnd ? formatDate(human.dateEnd) : null,
    periodStart: formatDate(periodStart),
    periodEnd: formatDate(periodEnd),
    nbOfWorkingDaysQuery,
    workingDays,
    dayRate: workingDays / nbOfWorkingDaysQuery,
    filledEtp: period.etp,
    queryEtpValue: (period.etp * workingDays) / nbOfWorkingDaysQuery,
    totalIndispo: totalIndispoRate !== 0 ? totalIndispoRate : null,
    queryIndispoValue: totalIndispoRate !== 0 ? logAccIndip : null,
    cetDays: totalCETWorkingDays !== 0 ? totalCETWorkingDays : null,
    abs: absOnPeriod !== 0 ? absOnPeriod : null,
    action99: indispoL3 !== 0 ? indispoL3 : null,
    effectifEtp: ((currentAbsEffectiveEtp ?? 0) * workingDays) / nbOfWorkingDaysQuery,
    logAccVentilation: logAccVentilation,
    ctx: formatCtxEntries([...log.ventilations, ...log.indisponibilites]),
    periodStartTimestamp: today(periodStart).getTime(),
    main: '',
    etptGlobal: null,
  }
}

export function pushMissingSegmentLog({ filteredPeriods, human, query, nbOfWorkingDaysQuery, logs, totalCETWorkingDays, emptyFlatMapReferentiel, indispoL3, pData }) {
  if (!filteredPeriods || !filteredPeriods.length) return logs

  const sorted = [...filteredPeriods].sort((a, b) => today(a.start) - today(b.start))
  const first = sorted[0]
  const queryStartDate = today(query.start)
  const agentArrival = human?.dateStart ? today(human.dateStart) : queryStartDate
  const gapStart = Math.max(queryStartDate, agentArrival)
  const firstStartDate = today(first.start)

  if (firstStartDate.getTime() <= gapStart) return logs

  // couvrir le trou depuis gapStart jusqu'au jour précédent le premier segment
  const missingStart = gapStart
  const missingEnd = new Date(firstStartDate)
  missingEnd.setDate(missingEnd.getDate() - 1)

  const missingWorkingDays = getWorkingDaysCount(missingStart, missingEnd)
  if (missingWorkingDays <= 0) return logs

  const syntheticPeriod = {
    periodId: `missing-${human.id}-${today(missingStart).getTime()}`,
    start: missingStart,
    end: missingEnd,
    etp: 0,
    effectiveETP: 0,
    activityIds: new Map(),
  }
  const syntheticLog = cloneDeep({ ventilations: [], indisponibilites: [] })

  logs.push(
    buildLogEntry({
      human,
      pData,
      periodStart: missingStart,
      periodEnd: missingEnd,
      nbOfWorkingDaysQuery,
      workingDays: missingWorkingDays,
      period: syntheticPeriod,
      totalIndispoRate: 0,
      logAccIndip: 0,
      totalCETWorkingDays,
      absOnPeriod: 0,
      indispoL3: 0,
      currentAbsEffectiveEtp: 0,
      logAccVentilation: 0,
      log: syntheticLog,
    }),
  )
  return logs
}

/**
  * Construit une liste plate de référentiels en respectant l'ordre hiérarchique
  * Les parents sont triés par rank, les enfants sont triés par rank et insérés après leur parent
  * @param {Array} referentiels - Liste des référentiels parents
  * @returns {Array} Liste plate ordonnée
  */
export function _buildOrderedFlatList(referentiels) {
  const flat = []
  for (const parent of referentiels) {
    flat.push(parent)
    if (parent.childrens && parent.childrens.length > 0) {
      const sortedChildren = orderBy(parent.childrens, 'rank', 'asc')
      flat.push(...sortedChildren)
    }
  }
  return flat
}

/**
 * Extrait l'ID d'un item (depuis idReferentiel ou contentieux.id)
 * @param {Object} item - Item contenant potentiellement un ID
 * @returns {*} ID de l'item ou null
 */
export function _getItemId(item) {
  return item.idReferentiel ?? item.contentieux?.id ?? null
}

/**
 * Crée un Map avec les différents formats d'ID (number, string) pour une recherche robuste
 * @param {Array} items - Liste d'items à indexer
 * @param {Function} getIdFn - Fonction pour extraire l'ID d'un item
 * @returns {Map} Map indexée par ID (number, string)
 */
export function _createIdMap(items, getIdFn) {
  const map = new Map()
  items.forEach((item) => {
    const id = getIdFn(item)
    if (id != null) {
      map.set(id, item)
      map.set(String(id), item)
      map.set(Number(id), item)
    }
  })
  return map
}

/**
 * Nombre d'une seule colonne. Une valeur vide ne reprend pas l'autre colonne.
 * @param {Object} row
 * @param {string} field
 * @returns {number|null}
 */
function _activityNumber(row, field) {
  const value = row?.[field]
  if (value != null && value !== '-' && !Number.isNaN(Number(value))) return Number(value)
  return null
}

/**
 * Somme d'un champ déjà résolu. Les null sont ignorés.
 * Le total parent est plancher à 0, comme sur l'écran d'activité.
 * @param {Array} items
 * @param {string} field
 * @param {boolean} floor
 * @returns {number|null}
 */
function _sumActivityField(items, field, floor = false) {
  let total = null
  for (const item of items || []) {
    const value = item?.[field]
    if (value == null || value === '-' || Number.isNaN(Number(value))) continue
    total = (total ?? 0) + Number(value)
  }
  if (total == null) return null
  return floor && total < 0 ? 0 : total
}

function _periodeTime(periode) {
  if (periode == null) return -Infinity
  const time = new Date(periode).getTime()
  return Number.isNaN(time) ? Number(periode) || -Infinity : time
}

function _latestActivity(rows) {
  let latest = null
  let latestTime = -Infinity
  for (const row of rows || []) {
    const time = _periodeTime(row.periode)
    if (time >= latestTime) {
      latest = row
      latestTime = time
    }
  }
  return latest
}

/**
 * Conserve séparément la valeur ajustée et la valeur logiciel.
 * @param {Object} activity
 * @returns {Object}
 */
function _normalizeActivity(activity) {
  return {
    periode: activity.periode,
    entrees: _activityNumber(activity, 'entrees'),
    originalEntrees: _activityNumber(activity, 'originalEntrees'),
    sorties: _activityNumber(activity, 'sorties'),
    originalSorties: _activityNumber(activity, 'originalSorties'),
    stock: _activityNumber(activity, 'stock'),
    originalStock: _activityNumber(activity, 'originalStock'),
  }
}

function _activitiesByContentieux(activities) {
  const map = new Map()
  for (const activity of activities || []) {
    const id = _getItemId(activity)
    if (id == null) continue
    const key = Number(id)
    const normalized = _normalizeActivity(activity)
    const bucket = map.get(key)
    if (bucket) bucket.push(normalized)
    else map.set(key, [normalized])
  }
  return map
}

/**
 * Total d'un contentieux parent pour un mois : uniquement les enfants « Compter ».
 * Un contentieux « 100. » est spécifique et reste hors de ce total.
 * @param {Object} parent
 * @param {Map} byContentieux
 * @returns {Array}
 */
function _parentMonthRows(parent, byContentieux) {
  const counted = (parent.childrens || []).filter((child) => child.compter === true && !isSpecificContentieux(child.code_import))
  const byPeriode = new Map()

  for (const child of counted) {
    for (const row of byContentieux.get(Number(child.id)) || []) {
      const time = _periodeTime(row.periode)
      const bucket = byPeriode.get(time)
      if (bucket) bucket.push(row)
      else byPeriode.set(time, [row])
    }
  }

  return [...byPeriode.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([, childRows]) => ({
      periode: childRows[0].periode,
      entrees: _sumActivityField(childRows, 'entrees', true),
      originalEntrees: _sumActivityField(childRows, 'originalEntrees', true),
      sorties: _sumActivityField(childRows, 'sorties', true),
      originalSorties: _sumActivityField(childRows, 'originalSorties', true),
      stock: _sumActivityField(childRows, 'stock', true),
      originalStock: _sumActivityField(childRows, 'originalStock', true),
    }))
}

function _valueOrDash(value) {
  return value == null ? '-' : value
}

/**
 * Entrées et sorties s'additionnent sur la période. Le stock est celui du dernier mois.
 * @param {Object} ref
 * @param {Array} rows
 * @returns {Object|null}
 */
function _emptySumRow(ref) {
  return {
    periode: null,
    entrees: '-',
    sorties: '-',
    stock: '-',
    originalEntrees: '-',
    originalSorties: '-',
    originalStock: '-',
    idReferentiel: ref.id,
    contentieux: {
      id: ref.id,
      code_import: ref.code_import ?? null,
      label: ref.label ?? null,
    },
  }
}

function _toSumRow(ref, rows) {
  // Un contentieux visible dans l'extracteur reste dans l'onglet total,
  // même si la juridiction n'a aucune activité sur la période.
  if (!rows.length) return _emptySumRow(ref)
  const latest = _latestActivity(rows)

  return {
    periode: replaceIfZero(latest?.periode),
    entrees: _valueOrDash(_sumActivityField(rows, 'entrees')),
    sorties: _valueOrDash(_sumActivityField(rows, 'sorties')),
    stock: _valueOrDash(latest?.stock),
    originalEntrees: _valueOrDash(_sumActivityField(rows, 'originalEntrees')),
    originalSorties: _valueOrDash(_sumActivityField(rows, 'originalSorties')),
    originalStock: _valueOrDash(latest?.originalStock),
    idReferentiel: ref.id,
    contentieux: {
      id: ref.id,
      code_import: ref.code_import ?? null,
      label: ref.label ?? null,
    },
  }
}

/**
 * Construit sumTab dans l'ordre des référentiels.
 * Le total d'un contentieux est la somme des sous-contentieux cochés « Compter », hors codes « 100. ».
 * Entrées, sorties et stocks ajustés restent distincts des valeurs logiciel.
 * @param {Array} activities - Liste des activités groupées par contentieux
 * @param {Array} flatReferentielsList - Liste plate ordonnée des référentiels
 * @returns {Array} sumTab ordonné
 */
export function _buildSumTab(activities, flatReferentielsList) {
  const byContentieux = _activitiesByContentieux(activities)

  return (flatReferentielsList || [])
    .map((ref) => {
      const hasChildren = Array.isArray(ref.childrens) && ref.childrens.length > 0
      const rows = hasChildren ? _parentMonthRows(ref, byContentieux) : byContentieux.get(Number(ref.id)) || []
      return _toSumRow(ref, rows)
    })
    .filter((item) => item != null)
}

/**
 * Construit orderedGroupedList dans l'ordre des référentiels
 * @param {Object} groupedActivities - Activités groupées par période
 * @param {Array} flatReferentielsList - Liste plate ordonnée des référentiels
 * @returns {Object} orderedGroupedList ordonné par période
 */
export function _buildOrderedGroupedList(groupedActivities, flatReferentielsList) {
  const filledGroupedList = fillMissingContentieux(groupedActivities, flatReferentielsList)
  const orderedGroupedList = {}

  for (const [periode, items] of Object.entries(filledGroupedList || {})) {
    const itemsMap = _createIdMap(items, (item) => _getItemId(item))

    orderedGroupedList[periode] = flatReferentielsList
      .map((ref) => {
        return itemsMap.get(ref.id) ?? itemsMap.get(String(ref.id)) ?? itemsMap.get(Number(ref.id)) ?? null
      })
      .filter((item) => item != null)
  }

  return orderedGroupedList
}

