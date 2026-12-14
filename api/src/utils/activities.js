import { startOfMonth } from 'date-fns'

/**
 * Cellule d'un fichier d'activité vers un entier, ou null si elle est vide.
 * « - », « 32.0 », « 1 234 » et « 1 548,0 » ne doivent pas faire échouer l'INSERT.
 * @param {*} value
 * @returns {number|null}
 */
export const toActivityNumber = (value) => {
  if (value === null || value === undefined) return null
  const text = String(value).trim().replace(/\s/g, '').replace(',', '.')
  if (text === '' || text.toLowerCase() === 'null' || text === '-') return null
  const number = Number(text)
  if (!Number.isFinite(number)) return null
  return Math.trunc(number)
}

/**
 * Mois d'une colonne période (AAAAMM ou AAAA-MM : le mois est sur les deux derniers caractères).
 * @param {*} value
 * @returns {Date|null}
 */
export const periodeFromImport = (value) => {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  if (text.length < 6) return null
  const year = Number(text.slice(0, 4))
  const month = Number(text.slice(-2)) - 1
  if (!Number.isInteger(year) || month < 0 || month > 11) return null
  return new Date(year, month)
}

/**
 * Formalise les activités d'un contentieux en fonction de ses sous contentieux
 * @param {*} childs
 * @param {Array} referentiels sous-contentieux et leur option « Compter »
 * @returns
 */
export const calculMainValuesFromChilds = (childs, referentiels) => {
  // Les anciennes cases décochées ont été enregistrées à null, au lieu de false.
  // Number : un id texte et un id nombre ne doivent pas vider le total parent.
  const countedIds = new Set(referentiels.filter((ref) => ref.compter === true).map((ref) => Number(ref.id)))
  childs = childs.filter((child) => countedIds.has(Number(child.contentieux_id)))

  const returnObject = {
    entrees: preformatActivitiesArray(childs, ['entrees', 'original_entrees']),
    original_entrees: preformatActivitiesArray(childs, ['original_entrees']),
    sorties: preformatActivitiesArray(childs, ['sorties', 'original_sorties']),
    original_sorties: preformatActivitiesArray(childs, ['original_sorties']),
    stock: preformatActivitiesArray(childs, ['stock', 'original_stock']),
    original_stock: preformatActivitiesArray(childs, ['original_stock']),
  }

  if (childs.every((c) => c.original_entrees === null)) {
    returnObject.original_entrees = null
  }

  if (childs.every((c) => c.entrees === null)) {
    returnObject.entrees = null
  }

  if (childs.every((c) => c.original_sorties === null)) {
    returnObject.original_sorties = null
  }

  if (childs.every((c) => c.sorties === null)) {
    returnObject.sorties = null
  }

  if (childs.every((c) => c.original_stock === null)) {
    returnObject.original_stock = null
  }

  if (childs.every((c) => c.stock === null)) {
    returnObject.stock = null
  }

  return returnObject
}

/**
 * Calcul du total d'un node
 * @param {*} list
 * @param {*} index
 * @returns
 */
export const preformatActivitiesArray = (list, index) => {
  let total = null
  for (const item of list || []) {
    for (let i = 0; i < index.length; i++) {
      const value = toActivityNumber(item[index[i]])
      if (value === null) continue
      total = (total ?? 0) + value
      break
    }
  }

  return total !== null && total < 0 ? 0 : total
}


/**
 * Compare deux données d'activité en messurant l'écart en % la différence absolue
 * @param {*} data1
 * @param {*} data2
 * @param {*} percentageThreshold
 * @param {*} absoluteThreshold
 */
export const compareGapBetweenData = (data1, data2, percentageThreshold, absoluteThreshold ) => {
  const absoluteDiff = Math.abs(data1 - data2)
  const gap = (absoluteDiff / data2) * 100

  if (gap >= percentageThreshold || absoluteDiff >= absoluteThreshold) {
    return {
      new: data1,
      last: data2,
    }
  }
  return null
}

/**
 * Clé d'une activité : un contentieux sur un mois.
 * @param {*} contentieuxId
 * @param {Date} periode
 * @returns {string}
 */
export const activityMonthKey = (contentieuxId, periode) => `${Number(contentieuxId)}|${startOfMonth(new Date(periode)).getTime()}`

/**
 * Prépare l'import d'un fichier d'activité pour une juridiction, sans toucher à la base.
 * Les lignes sont lues dans l'ordre du fichier, comme l'ancienne boucle ligne à ligne :
 * - une ligne sans code import, avec un code inconnu ou sans période est ignorée ;
 * - la date minimale compte toutes les lignes retenues, même inchangées ;
 * - une activité du mois existe et diffère → ses valeurs logiciel sont remplacées ;
 * - aucune activité du mois → elle est créée (une seconde ligne du même mois la met à jour).
 * @param {Array} csv lignes du fichier (code_import, periode, entrees, sorties, stock)
 * @param {Object} contentieuxIdByCode code import → id du contentieux
 * @param {Array} existingRows activités déjà en base (id, periode, contentieux_id, original_*)
 * @param {*} HRBackupId
 * @returns {{ toCreate: Array, toUpdate: Array, minDate: Date|null, counts: Object }}
 */
export const planActivityImport = (csv, contentieuxIdByCode, existingRows, HRBackupId) => {
  const byKey = new Map()
  // Si plusieurs activités existent sur le même mois, on garde la plus ancienne (id le plus petit).
  const sortedExisting = [...(existingRows || [])].sort((a, b) => a.id - b.id)
  for (const row of sortedExisting) {
    const key = activityMonthKey(row.contentieux_id, row.periode)
    if (!byKey.has(key)) byKey.set(key, { ...row })
  }

  const toCreate = []
  const toUpdate = new Map()
  const counts = { created: 0, updated: 0, unchanged: 0, ignored: 0 }
  let minDate = null

  for (let i = 0; i < csv.length; i++) {
    const code = csv[i].code_import
    const contentieuxId = code ? contentieuxIdByCode[code] : null
    if (!contentieuxId) {
      counts.ignored++
      continue
    }

    const periode = periodeFromImport(csv[i].periode)
    if (!periode) {
      counts.ignored++
      continue
    }

    if (minDate === null || periode.getTime() < minDate.getTime()) {
      minDate = new Date(periode)
    }

    const entrees = toActivityNumber(csv[i].entrees)
    const sorties = toActivityNumber(csv[i].sorties)
    const stock = toActivityNumber(csv[i].stock)

    const key = activityMonthKey(contentieuxId, periode)
    const exist = byKey.get(key)

    if (exist && (entrees !== exist.original_entrees || sorties !== exist.original_sorties || stock !== exist.original_stock)) {
      exist.original_entrees = entrees
      exist.original_sorties = sorties
      exist.original_stock = stock
      if (exist.id) toUpdate.set(exist.id, exist)
      counts.updated++
    } else if (!exist) {
      const created = {
        hr_backup_id: HRBackupId,
        periode,
        contentieux_id: contentieuxId,
        original_entrees: entrees,
        original_sorties: sorties,
        original_stock: stock,
      }
      toCreate.push(created)
      byKey.set(key, created)
      counts.created++
    } else {
      counts.unchanged++
    }
  }

  return {
    toCreate,
    toUpdate: [...toUpdate.values()].map((row) => ({
      id: row.id,
      original_entrees: row.original_entrees,
      original_sorties: row.original_sorties,
      original_stock: row.original_stock,
    })),
    minDate,
    counts,
  }
}
