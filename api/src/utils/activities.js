import { isSpecificContentieux } from './referentiel'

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
 * Formalise les activités d'un contentieux en fonction de ses sous contentieux.
 * Un contentieux « 100. » est spécifique : il ne remonte pas dans le total parent.
 * @param {*} childs
 * @param {Array} referentiels sous-contentieux et leur option « Compter »
 * @returns
 */
export const calculMainValuesFromChilds = (childs, referentiels) => {
  // Les anciennes cases décochées ont été enregistrées à null, au lieu de false.
  // Number : un id texte et un id nombre ne doivent pas vider le total parent.
  const countedIds = new Set(
    referentiels
      .filter((ref) => ref.compter === true && !isSpecificContentieux(ref.code_import))
      .map((ref) => Number(ref.id)),
  )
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
 * Stock saisi par un utilisateur, à conserver tel quel.
 * undefined : pas de saisie manuelle, le stock doit être recalculé
 * à partir du mois précédent et des entrées / sorties.
 * 0 est une saisie, pas une absence de valeur.
 * @param {*} value dernière valeur d'historique du stock
 * @returns {number|undefined}
 */
export const manualActivityStock = (value) => {
  if (value === null || value === undefined || value === '') return undefined
  const number = Math.trunc(Number(value))
  if (!Number.isFinite(number)) return undefined
  return number < 0 ? 0 : number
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
