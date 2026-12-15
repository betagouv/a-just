/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 * Écritures en base de l'import des agents TPR. Supprimer ce dossier ensuite.
 */
import { Op } from 'sequelize'
import {
  agentUrl,
  containsMatricule,
  contentieuxAvailableOnBackup,
  displayName,
  formatDay,
  isOpenEnded,
  isZeroEtpT,
  matchFonction,
  matchTprx,
  parseEtp,
  parseFrenchDate,
  pickAgent,
  reportLine,
  resolveDuplicateMatricules,
  resolveLolfi,
  tprBelongsToArrondissement,
} from './import-effectifs'

const BATCH_LIMIT = 30

/**
 * @param {object} models
 */
export async function loadImportContext(models) {
  const [tprxList, fonctions, categories] = await Promise.all([
    models.TJ.findAll({
      attributes: ['id', 'label', 'backup_id', 'type', 'parent_id'],
      where: { type: 'TPRX' },
      raw: true,
      logging: false,
    }),
    models.HRFonctions.findAll({
      attributes: ['id', 'code', 'label', 'category_id'],
      raw: true,
      logging: false,
    }),
    models.HRCategories.findAll({
      attributes: ['id', 'label'],
      raw: true,
      logging: false,
    }),
  ])

  const greffe = categories.find((item) => item.label === 'Greffe') || null
  const magistrat = categories.find((item) => item.label === 'Magistrat') || null
  return { tprxList, fonctions, greffe, magistrat }
}

/**
 * @param {object} models
 * @param {{ id: number, label: string, backup_id: number | null }} tprx
 */
async function ensureBackupId(models, tprx) {
  if (tprx.backup_id) return tprx.backup_id
  const backupId = await models.HRBackups.findOrCreateLabel(tprx.label, null, null, false)
  await models.TJ.update({ backup_id: backupId }, { where: { id: tprx.id }, logging: false })
  tprx.backup_id = backupId
  return backupId
}

function identityOf(row) {
  return {
    matricule: row.hmatricule,
    prenom: row.prenom,
    nom: row.nomUsage || row.nom || row.nomMarital || '',
  }
}

function errorResult(row, message, simulate = false) {
  return {
    status: 'error',
    line: reportLine([
      ...(simulate ? ['SIMULATION'] : []),
      'ERREUR',
      `ligne ${row?.line || '?'}`,
      displayName(row || {}),
      row?.hmatricule ? `matricule ${row.hmatricule}` : '',
      message,
    ]),
    backupIds: [],
    url: null,
    simulatedAgent: null,
  }
}

function simulatedCandidate(item, index) {
  const prenom = item?.prenom || ''
  const nom = item?.nom || ''
  return {
    id: `simulation-${index}`,
    matricule: `${item?.hmatricule || ''}${prenom}`,
    registration_number: `${item?.hmatricule || ''}${nom}${prenom}`,
    first_name: prenom,
    last_name: nom,
    hmatricule: item?.hmatricule || '',
    tprxLabel: item?.tprxLabel || '',
  }
}

/**
 * @param {object} models
 * @param {object} row
 * @param {object} context
 * @param {string} frontUrl
 * @param {{ simulate?: boolean, simulated?: object[] }} [options]
 */
export async function importOneAgent(models, row, context, frontUrl, options = {}) {
  const simulate = options.simulate === true
  if (!row?.hmatricule || row.hmatricule.length < 3) {
    return errorResult(row, 'matricule absent ou trop court pour une recherche « contient »', simulate)
  }

  const matched = matchTprx(context.tprxList, row.codejur)
  if (!matched.tprx) return errorResult(row, matched.error, simulate)

  const backupId = simulate ? matched.tprx.backup_id || null : await ensureBackupId(models, matched.tprx)
  const like = `%${row.hmatricule.replace(/[\\%_]/g, '\\$&')}%`
  const candidates = await models.HumanResources.findAll({
    attributes: ['id', 'first_name', 'last_name', 'matricule', 'registration_number', 'backup_id', 'date_entree', 'date_sortie'],
    where: {
      [Op.or]: [{ matricule: { [Op.iLike]: like } }, { registration_number: { [Op.iLike]: like } }],
    },
    raw: true,
    logging: false,
  })
  const kept = candidates.filter(
    (agent) => containsMatricule(agent.matricule, row.hmatricule) || containsMatricule(agent.registration_number, row.hmatricule),
  )
  const classified = await classifyByArrondissement(models, kept, matched.tprx)

  if (classified.inside.length) {
    const duplicate = await resolveInsideArrondissement(models, row, classified.inside, frontUrl, simulate)
    if (duplicate.error) return duplicate.error
    if (duplicate.agent) return moveAgentContentieux(models, row, duplicate.agent, matched.tprx, backupId, frontUrl, simulate)
  } else if (classified.unknown.length) {
    return unknownArrondissementError(row, classified.unknown, matched.tprx, frontUrl, simulate)
  } else if (classified.outside.length) {
    const planned = plannedResult(row, options)
    if (planned) return planned
    return createAgent(models, row, matched.tprx, backupId, context, frontUrl, simulate, classified.outside)
  }

  const planned = plannedResult(row, options)
  if (planned) return planned

  return createAgent(models, row, matched.tprx, backupId, context, frontUrl, simulate)
}

function plannedResult(row, options) {
  if (options.simulate !== true) return null
  const planned = pickAgent((options.simulated || []).map(simulatedCandidate), identityOf(row))
  if (planned.ambiguous.length) {
    return errorResult(row, `plusieurs fiches de cette simulation contiennent le matricule ${row.hmatricule}`, true)
  }
  if (!planned.agent) return null
  return {
    status: 'existing',
    line: reportLine([
      'SIMULATION',
      'DÉJÀ PRÉVU',
      `ligne ${row.line}`,
      displayName(row),
      `matricule ${row.hmatricule}`,
      `fiche déjà prévue plus tôt dans ce fichier sur ${planned.agent.tprxLabel || 'un TPRX'}`,
      'aucun contentieux ne serait déplacé',
      'pas d’URL, fiche non enregistrée',
    ]),
    backupIds: [],
    url: null,
    simulatedAgent: null,
  }
}

async function classifyByArrondissement(models, agents, tprx) {
  const backupIds = [...new Set(agents.map((agent) => agent.backup_id).filter((id) => id != null))]
  const tjs = backupIds.length
    ? await models.TJ.findAll({
      attributes: ['id', 'label', 'parent_id', 'backup_id'],
      where: { backup_id: { [Op.in]: backupIds } },
      raw: true,
      logging: false,
    })
    : []
  const byBackup = new Map()
  tjs.forEach((tj) => {
    const key = Number(tj.backup_id)
    const list = byBackup.get(key) || []
    list.push(tj)
    byBackup.set(key, list)
  })

  const inside = []
  const outside = []
  const unknown = []
  agents.forEach((agent) => {
    const agentTjs = agent.backup_id == null ? [] : byBackup.get(Number(agent.backup_id)) || []
    const place = { agent, agentTjs }
    if (agentTjs.some((tj) => tprBelongsToArrondissement(tj, tprx))) inside.push(agent)
    else if (!agent.backup_id || !agentTjs.length || tprx.parent_id == null) unknown.push(place)
    else outside.push(place)
  })
  return { inside, outside, unknown }
}

async function resolveInsideArrondissement(models, row, agents, frontUrl, simulate) {
  if (agents.length < 2) return { agent: agents[0] || null, error: null }
  const situations = await models.HRSituations.findAll({
    attributes: ['human_id'],
    where: { human_id: { [Op.in]: agents.map((item) => item.id) } },
    raw: true,
    logging: false,
  })
  const resolved = resolveDuplicateMatricules(agents, situations.map((item) => item.human_id))
  if (resolved.ambiguous.length) {
    const urls = resolved.ambiguous.map((item) => `#${item.id} ${agentUrl(frontUrl, item.id)}`).join(' ; ')
    const ignored = resolved.ignoredWithoutSituation
      ? `${resolved.ignoredWithoutSituation} fiche${resolved.ignoredWithoutSituation > 1 ? 's' : ''} sans situation ignorée${resolved.ignoredWithoutSituation > 1 ? 's' : ''}. `
      : ''
    return {
      agent: null,
      error: errorResult(
        row,
        `${ignored}plusieurs fiches avec situation contiennent le matricule ${row.hmatricule} dans l'arrondissement, aucun traitement : ${urls}`,
        simulate,
      ),
    }
  }
  return { agent: resolved.agent, error: null }
}

function unknownArrondissementError(row, unknown, tprx, frontUrl, simulate) {
  const details = unknown.map(({ agent, agentTjs }) => {
    const url = agentUrl(frontUrl, agent.id)
    const fiche = agentTjs.map((tj) => tj.label).filter(Boolean).join(', ')
    if (!agent.backup_id || !fiche) return `fiche #${agent.id} sans arrondissement : ${url}`
    if (tprx.parent_id == null) return `le TPR ${tprx.label} n'appartient à aucun arrondissement : ${url}`
    return `arrondissement non vérifié pour ${fiche} : ${url}`
  })
  return errorResult(row, details.join(' ; '), simulate)
}

async function moveAgentContentieux(models, row, agent, tprx, tprxBackupId, frontUrl, simulate) {
  const situations = await models.HRSituations.findAll({
    attributes: ['id', 'date_start'],
    where: { human_id: agent.id },
    order: [
      ['date_start', 'DESC'],
      ['id', 'DESC'],
    ],
    raw: true,
    logging: false,
  })

  const today = new Date()
  today.setHours(23, 59, 59, 999)
  const started = situations.filter((item) => item.date_start && new Date(item.date_start) <= today)
  const situation = started[0] || situations[situations.length - 1] || null
  const url = agentUrl(frontUrl, agent.id)
  const who = `${displayName(row)} (fiche ${agent.first_name || ''} ${agent.last_name || ''} #${agent.id})`.replace(/\s+/g, ' ')

  if (!situation) {
    return {
      status: 'existing',
      line: reportLine([
        ...(simulate ? ['SIMULATION'] : []),
        'DÉJÀ PRÉSENT',
        `ligne ${row.line}`,
        who,
        `matricule ${row.hmatricule}`,
        tprx.label,
        simulate ? 'aucune situation, aucun contentieux ne serait déplacé' : 'aucune situation, aucun contentieux déplacé',
        url,
      ]),
      backupIds: simulate ? [] : [agent.backup_id, tprxBackupId].filter(Boolean),
      url,
      simulatedAgent: null,
    }
  }

  const activities = await models.HRActivities.findAll({
    attributes: ['id', 'backup_id', 'nac_id'],
    where: { hr_situation_id: situation.id },
    include: [
      {
        model: models.ContentieuxReferentiels,
        attributes: ['id', 'only_to_hr_backup'],
        required: true,
      },
    ],
    logging: false,
  })

  const toMove = []
  let already = 0
  let skipped = 0
  const backupIds = new Set([agent.backup_id, tprxBackupId].filter(Boolean))

  for (const activity of activities) {
    const referentiel = activity.ContentieuxReferentiel
    const onlyTo = referentiel?.only_to_hr_backup ?? null
    const currentBackupId = activity.backup_id || agent.backup_id
    if (currentBackupId) backupIds.add(currentBackupId)

    if (!contentieuxAvailableOnBackup(onlyTo, tprxBackupId)) {
      skipped += 1
      continue
    }
    if (Number(currentBackupId) === Number(tprxBackupId)) {
      already += 1
      continue
    }
    toMove.push(activity.id)
  }

  if (!simulate) {
    const transaction = await models.HumanResources.sequelize.transaction()
    try {
      if (toMove.length) {
        await models.HRActivities.update(
          { backup_id: tprxBackupId },
          { where: { id: { [Op.in]: toMove } }, transaction, logging: false },
        )
      }
      await models.HumanResources.update(
        { updated_at: new Date() },
        { where: { id: agent.id }, transaction, logging: false },
      )
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
  }

  const movedText = toMove.length
    ? simulate
      ? `${toMove.length} contentieux seraient déplacés vers ${tprx.label}`
      : `${toMove.length} contentieux déplacé${toMove.length > 1 ? 's' : ''} vers ${tprx.label}`
    : simulate
      ? `aucun contentieux ne serait déplacé vers ${tprx.label}`
      : `aucun contentieux déplacé vers ${tprx.label}`
  const details = [movedText]
  if (already) details.push(`${already} déjà sur ce TPRX`)
  if (skipped) {
    details.push(
      simulate
        ? `${skipped} ${skipped > 1 ? 'resteraient' : 'resterait'} non disponible${skipped > 1 ? 's' : ''} sur ce TPRX`
        : `${skipped} laissé${skipped > 1 ? 's' : ''} (non disponible${skipped > 1 ? 's' : ''} sur ce TPRX)`,
    )
  }
  if (simulate && !tprxBackupId) details.push('backup du TPRX absent : il serait créé')
  details.push(`situation du ${formatDay(new Date(situation.date_start))}`)

  return {
    status: toMove.length ? 'moved' : 'existing',
    line: reportLine([
      ...(simulate ? ['SIMULATION'] : []),
      toMove.length ? (simulate ? 'SERAIT DÉPLACÉ' : 'DÉPLACÉ') : 'DÉJÀ PRÉSENT',
      `ligne ${row.line}`,
      who,
      `matricule ${row.hmatricule}`,
      details.join(', '),
      url,
    ]),
    backupIds: simulate ? [] : [...backupIds],
    url,
    simulatedAgent: null,
  }
}

async function createAgent(models, row, tprx, tprxBackupId, context, frontUrl, simulate, previous = []) {
  const mutation = previous.length > 0
  if (isZeroEtpT(row.etpT)) {
    return {
      status: 'skipped',
      line: reportLine([
        ...(simulate ? ['SIMULATION'] : []),
        'IGNORÉ',
        `ligne ${row.line}`,
        displayName(row),
        `matricule ${row.hmatricule}`,
        tprx.label,
        mutation ? 'etp_t à 0, nouvelle fiche non créée, ancienne fiche conservée' : 'etp_t à 0, fiche non créée',
      ]),
      backupIds: [],
      url: null,
      simulatedAgent: null,
    }
  }

  const arrival = parseFrenchDate(row.debut)
  if (!arrival) return errorResult(row, `date d'arrivée illisible (${row.debut || 'vide'})`, simulate)

  const end = parseFrenchDate(row.fin)
  const departure = end && !isOpenEnded(end) ? end : null
  const { etp, source } = parseEtp(row.etpT, row.posad)
  const etpValue = etp == null ? 0 : etp
  const role = resolveLolfi(row.lolfi, row.fonction)
  const categoryRecord = role.categoryLabel === 'Magistrat' ? context.magistrat : role.categoryLabel === 'Greffe' ? context.greffe : null
  const categoryIdFromLolfi = categoryRecord?.id ?? null
  const fonction = matchFonction(context.fonctions, role.fonctionSource, categoryIdFromLolfi)
  const categoryId = categoryIdFromLolfi ?? fonction?.category_id ?? null
  const lastName = row.nomUsage || row.nom || row.nomMarital || ''
  const notes = []
  if (mutation) {
    const kept = previous.map(({ agent, agentTjs }) => {
      const place = agentTjs.map((tj) => tj.label).filter(Boolean).join(', ') || 'juridiction inconnue'
      return `${place} ${agentUrl(frontUrl, agent.id)}`
    }).join(' ; ')
    notes.push(`mutation, ancienne fiche conservée : ${kept}`)
    notes.push('aucune ventilation, affecté au TPRX')
  }
  if (etp == null) notes.push(simulate ? 'etp_t et posad illisibles, etp serait enregistré à 0' : 'etp_t et posad illisibles, etp enregistré à 0')
  else notes.push(`etp ${etpValue} (${source})`)
  if (row.posad) notes.push(`posad ${row.posad}`)
  if (role.known) notes.push(`catégorie ${role.categoryLabel}`)
  else if (row.lolfi) notes.push(`info LOLFI « ${row.lolfi} » inconnue, catégorie non déterminée`)
  else notes.push('info LOLFI absente, catégorie non déterminée')
  if (fonction) {
    const origin = role.fonctionFrom === 'colonne N' ? ` (colonne N « ${row.fonction} »)` : role.fonctionFrom === 'colonne L' ? ' (colonne L)' : ''
    notes.push(`fonction ${fonction.label || fonction.code}${origin}`)
  } else if (role.fonctionSource) {
    notes.push(`fonction ${role.fonctionSource} introuvable, fiche ${simulate ? 'serait créée' : 'créée'} sans fonction`)
  } else notes.push('fonction absente')
  if (role.known && !categoryId) notes.push(`catégorie ${role.categoryLabel} introuvable`)
  notes.push(`arrivée ${formatDay(arrival)}`)
  if (departure) notes.push(`départ ${formatDay(departure)}`)
  if (end && isOpenEnded(end)) notes.push('fin ouverte ignorée')
  if (simulate && !tprxBackupId) notes.push('backup du TPRX absent : il serait créé')

  const simulatedAgent = {
    hmatricule: row.hmatricule,
    prenom: row.prenom || '',
    nom: lastName,
    tprxLabel: tprx.label,
  }

  const createdLabel = mutation ? 'CRÉÉ (MUTATION)' : 'CRÉÉ'
  const wouldCreateLabel = mutation ? 'SERAIT CRÉÉ (MUTATION)' : 'SERAIT CRÉÉ'
  if (simulate) {
    return {
      status: 'created',
      line: reportLine(['SIMULATION', wouldCreateLabel, `ligne ${row.line}`, displayName(row), `matricule ${row.hmatricule}`, tprx.label, notes.join(', '), 'pas d’URL, fiche non enregistrée']),
      backupIds: [],
      url: null,
      simulatedAgent,
    }
  }

  const transaction = await models.HumanResources.sequelize.transaction()
  try {
    const created = await models.HumanResources.create(
      {
        first_name: row.prenom || '',
        last_name: lastName,
        matricule: row.hmatricule,
        registration_number: `${row.hmatricule}${lastName}${row.prenom || ''}`,
        backup_id: tprxBackupId,
        juridiction: tprx.label,
        date_entree: arrival,
        date_sortie: departure,
        updated_at: new Date(),
      },
      { transaction, logging: false },
    )
    await models.HRSituations.create(
      {
        human_id: created.id,
        etp: etpValue,
        category_id: categoryId,
        fonction_id: fonction?.id || null,
        date_start: arrival,
      },
      { transaction, logging: false },
    )
    await transaction.commit()

    const url = agentUrl(frontUrl, created.id)
    return {
      status: 'created',
      line: reportLine([createdLabel, `ligne ${row.line}`, displayName(row), `matricule ${row.hmatricule}`, tprx.label, notes.join(', '), url]),
      backupIds: [tprxBackupId],
      url,
      simulatedAgent: null,
    }
  } catch (error) {
    await transaction.rollback()
    throw error
  }
}

/**
 * @param {object} models
 * @param {object[]} rows
 * @param {string} frontUrl
 * @param {{ simulate?: boolean, simulated?: object[] }} [options]
 */
export async function importAgentBatch(models, rows, frontUrl, options = {}) {
  if (!Array.isArray(rows)) throw new Error('La liste des agents est illisible.')
  if (rows.length > BATCH_LIMIT) throw new Error(`Lot trop grand (${rows.length}). Maximum ${BATCH_LIMIT}.`)

  const simulate = options.simulate === true
  const planned = Array.isArray(options.simulated) ? [...options.simulated] : []
  const context = await loadImportContext(models)
  const results = []
  const backupIds = new Set()

  for (const row of rows) {
    try {
      const result = await importOneAgent(models, row, context, frontUrl, { simulate, simulated: planned })
      results.push(result)
      if (simulate && result.simulatedAgent) planned.push(result.simulatedAgent)
      if (!simulate) {
        for (const backupId of result.backupIds || []) backupIds.add(Number(backupId))
      }
    } catch (error) {
      results.push(errorResult(row, error?.message || 'erreur inattendue', simulate))
    }
  }

  return {
    results,
    backupIds: simulate ? [] : [...backupIds],
    simulated: simulate ? planned : [],
  }
}
