import Route, { Access } from './Route'
import { Types } from '../utils/types'
import {
  EXECUTE_VENTILATION,
  USER_REMOVE_HR,
  HUMAN_RESOURCE_PAGE_LOAD,
  HUMAN_RESOURCE_NEW_SITUATION_SAVED,
  HUMAN_RESOURCE_SITUATION_UPDATED,
  VENTILATION_DATE_CHANGE,
  VENTILATION_CATEGORY_CHANGE,
} from '../constants/log-codes'
import { preformatHumanResources } from '../utils/ventilator'
import { getBgCategoryColor, getCategoryColor, getHoverCategoryColor } from '../constants/categories'
import { copyArray } from '../utils/array'
import { getHumanRessourceList } from '../utils/humanServices'
import { getCategoriesByUserAccess, getCategoriesIdByUserAccess } from '../utils/hr-catagories'
import { today } from '../utils/date'
import { findAllSituations, findSituation } from '../utils/human-resource'
import { orderBy } from 'lodash'
import { etpLabel } from '../constants/referentiel'
import { loadHrWithActivityOnBackups, loadOrWarmHR } from '../utils/redis'

/**
 * Route des fiches
 */
export default class RouteHumanResources extends Route {
  // model de BDD
  model

  /**
   * Constructeur
   * @param {*} params
   */
  constructor(params) {
    super(params)

    this.model = params.models.HumanResources
  }

  async assertBackupAccess(ctx, backupId) {
    const backupIds = await this.models.HRBackups.haveAccess(backupId, ctx.state.user.id)
    if (!backupIds || backupIds.length === 0) {
      ctx.throw(403, "Vous n'avez pas accès")
    }
    return backupIds
  }

  async assertHrAccess(ctx, hrId) {
    if (!(await this.model.haveAccess(hrId, ctx.state.user.id))) {
      ctx.throw(403, "Vous n'avez pas accès")
    }
  }

  /**
   * Refus si l'agent est ventilé sur une juridiction inaccessible.
   * @param {*} ctx
   * @param {number} hrId
   */
  async assertCanEditAgent(ctx, hrId) {
    const backupIds = await this.model.listAssignedBackupIds(hrId)
    if (!backupIds) {
      ctx.throw(404, 'Fiche introuvable')
    }
    if (!(await this.model.hasAccessToEveryBackup(backupIds, ctx.state.user.id))) {
      ctx.throw(403, "Cet agent est affecté sur des juridictions auxquelles vous n'avez pas accès")
    }
  }

  /**
   * L'accès complet du groupe autorise à modifier toutes les juridictions d'un agent.
   * Une juridiction hors groupe s'édite entièrement.
   * @param {number} userId
   * @param {number} backupId
   */
  async userHasFullGroupAccess(userId, backupId) {
    const { groups } = await this.models.Groups.listGroupsForUser(userId)
    const group = (groups || []).find((item) => (item.backups || []).some((backup) => backup.id === Number(backupId)))
    if (!group) return true
    return group.fullAccess === true
  }

  async writeLog(ctx, code, payload) {
    await this.models.Logs.addLog(code, ctx.state.user.id, payload)
    this.sendOk(ctx, 'Ok')
  }

  /**
   * Interface de la liste des juridictions
   * @param {*} backupId
   */
  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.any(),
    }),
    accesses: [Access.canVewHR],
  })
  async getCurrentHr(ctx) {
    let { backupId } = this.body(ctx)
    const backups = await this.model.models.HRBackups.list(ctx.state.user.id)
    backupId = backupId || (backups.length ? backups[backups.length - 1].id : null)

    await this.assertBackupAccess(ctx, backupId)

    this.sendOk(ctx, {
      backups,
      backupId,
      categories: await this.models.HRCategories.getAll(),
      fonctions: await this.models.HRFonctions.getAll(),
    })
  }

  /**
   * Interface pour supprimer une juridiction
   */
  @Route.Delete({
    path: 'remove-backup/:backupId',
    accesses: [Access.canEditHR],
  })
  async removeBackup(ctx) {
    const { backupId } = ctx.params

    await this.assertBackupAccess(ctx, backupId)

    await this.model.models.HRBackups.removeBackup(backupId)

    this.sendOk(ctx, 'OK')
  }

  /**
   * Interface pour copier une juridiction
   * @param {*} backupId
   * @param {*} backupName
   */
  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.number().required(),
      backupName: Types.string().required(),
    }),
    accesses: [Access.canEditHR],
  })
  async duplicateBackup(ctx) {
    const { backupId, backupName } = this.body(ctx)

    await this.assertBackupAccess(ctx, backupId)

    this.sendOk(ctx, await this.model.models.HRBackups.duplicateBackup(backupId, backupName))
  }

  /**
   * Interface qui retourne toutes les juridictions
   */
  @Route.Get({
    accesses: [Access.isAdmin],
  })
  async getBackupList(ctx) {
    this.sendOk(ctx, await this.model.models.HRBackups.getAll())
  }

  /**
   * Interface qui permet la creation ou maj d'une fiche
   * @param {*} backupId
   * @param {*} hr
   */
  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.number(),
      hr: Types.any(),
    }),
    accesses: [Access.canEditHR],
  })
  async updateHr(ctx) {
    const { backupId, hr } = this.body(ctx)

    await this.assertBackupAccess(ctx, backupId)

    const scopedToBackup = Number(backupId) > 0 && !(await this.userHasFullGroupAccess(ctx.state.user.id, backupId))
    if (hr?.id > 0) {
      await this.assertHrAccess(ctx, hr.id)
      if (!scopedToBackup) {
        await this.assertCanEditAgent(ctx, hr.id)
      }
    }

    let hrToSave = hr
    if (scopedToBackup && hr?.situations) {
      try {
        hrToSave = {
          ...hr,
          situations: await this.model.scopeSituationsToBackup(hr.situations, hr.id, backupId),
        }
      } catch (error) {
        if (error.status === 403) ctx.throw(403, error.message)
        throw error
      }
    }

    const updatedAgent = await this.model.updateHR(hrToSave, backupId)

    if (!updatedAgent?.id) {
      console.error('❌ Impossible de récupérer un agent valide après updateHR', updatedAgent)
      return this.sendError(ctx, "Erreur lors de la mise à jour de l'agent")
    }

    this.sendOk(ctx, updatedAgent)
  }

  /**
   * Interface de suppression d'une fiche
   */
  @Route.Delete({
    path: 'remove-hr/:hrId',
    accesses: [Access.canEditHR],
  })
  async removeHR(ctx) {
    const { hrId } = ctx.params

    // Vérifie l'accès
    if (await this.models.HumanResources.haveAccess(hrId, ctx.state.user.id)) {
      await this.assertCanEditAgent(ctx, hrId)
      const removedAgent = await this.model.removeHR(hrId)

      if (removedAgent && removedAgent.backupId) {
        // Log
        await this.models.Logs.addLog(USER_REMOVE_HR, ctx.state.user.id, { hrId })

        this.sendOk(ctx, 'Ok')
      } else {
        ctx.throw(401, "Cette personne n'est pas supprimable ou introuvable !")
      }
    } else {
      this.sendOk(ctx, null)
    }
  }

  /**
   * Interface de suppression d'une fiche (For test only)
   */
  @Route.Delete({
    path: 'remove-hr-test/:hrId',
    accesses: [Access.canEditHR],
  })
  async removeHRTest(ctx) {
    if (process.env.NODE_ENV !== 'test') {
      ctx.throw(401, "Cette route n'est pas disponible")
    }

    const { hrId } = ctx.params

    if (await this.models.HumanResources.haveAccess(hrId, ctx.state.user.id)) {
      const onRemoveHR = await this.model.removeHRTest(hrId)

      if (onRemoveHR) {
        this.sendOk(ctx, 'Ok')
      } else {
        ctx.throw(401, "Cette personne n'est pas supprimable !")
      }
    } else {
      this.sendOk(ctx, null)
    }
  }

  /**
   * Interface de suppression d'une situation d'une fiche
   */
  @Route.Delete({
    path: 'remove-situation/:situationId',
    accesses: [Access.canEditHR],
  })
  async removeSituation(ctx) {
    const { situationId } = ctx.params

    const hrId = await this.models.HRSituations.haveHRId(situationId, ctx.state.user.id)
    if (hrId) {
      await this.assertCanEditAgent(ctx, hrId)
      if (await this.models.HRSituations.destroySituationId(situationId)) {
        const agent = await this.model.getHr(hrId)
        this.sendOk(ctx, agent)
      }
    }

    this.sendOk(ctx, null)
  }

  /**
   * Interface de suppression d'une situation d'une fiche (For test only)
   */
  @Route.Delete({
    path: 'remove-situation-test/:situationId',
    accesses: [Access.canEditHR],
  })
  async removeSituationTest(ctx) {
    if (process.env.NODE_ENV !== 'test') {
      ctx.throw(401, "Cette route n'est pas disponible")
    }

    const { situationId } = ctx.params
    const hrId = await this.models.HRSituations.haveHRId(situationId, ctx.state.user.id)
    if (hrId) {
      if (await this.models.HRSituations.destroyById(situationId, { force: true })) {
        this.sendOk(ctx, await this.model.getHr(hrId))
      }
    }

    this.sendOk(ctx, null)
  }

  /**
   * Interface de la liste des fiches d'une juridiction
   * @param {*} workspaceId
   * @param {*} date
   * @param {*} contentieuxIds
   * @param {*} categoriesIds
   * @param {*} extractor
   * @param {*} endPeriodToCheck
   */
  @Route.Post({
    bodyType: Types.object().keys({
      workspaceId: Types.number().required(),
      date: Types.date().required(),
      contentieuxIds: Types.array(),
      subContentieuxIds: Types.array(),
      categoriesIds: Types.array().required(),
      endPeriodToCheck: Types.date(),
    }),
    accesses: [Access.canVewHR],
  })
  async filterList(ctx) {
    let { workspaceId, date, endPeriodToCheck, categoriesIds, contentieuxIds, subContentieuxIds } = this.body(ctx)

    const backupIds = await this.assertBackupAccess(ctx, workspaceId)

    date = today(date)

    let hr = await loadOrWarmHR(backupIds, this.models, ctx.state.user.id)
    hr = hr.concat(await loadHrWithActivityOnBackups(backupIds, this.models, ctx.state.user.id, date, hr))
    const preformatedAllHumanResource = preformatHumanResources(hr, date)
    let list = await getHumanRessourceList(preformatedAllHumanResource, contentieuxIds, subContentieuxIds, categoriesIds, date, endPeriodToCheck)
    const allCategories = await this.models.HRCategories.getAll()

    let listFiltered = [...list]
    const categories = getCategoriesByUserAccess(allCategories, ctx.state.user)
    const originalReferentiel = await this.models.ContentieuxReferentiels.getReferentiels(backupIds, null, false, null, false, false)

    const listFormated = categories
      .filter((c) => categoriesIds.indexOf(c.id) !== -1)
      .map((category) => {
        let label = category.label
        let referentiel = copyArray(originalReferentiel)
          .filter((r) => r.label !== 'Indisponibilité')
          .map((ref) => {
            ref.totalAffected = 0
            return ref
          })

        let group = listFiltered.filter((h) => h.category && h.category.id === category.id)

        if (group.length > 1) {
          if (label.indexOf('agistrat') === 1) {
            label = label.replace('agistrat', 'agistrats du siège')
          } else {
            //label += 's'
          }
        }

        return {
          textColor: getCategoryColor(label),
          bgColor: getBgCategoryColor(label),
          hoverColor: getHoverCategoryColor(label),
          referentiel,
          label,
          hr: group,
          categoryId: category.id,
        }
      })

    // if filter by user access to categories
    const ids = categories.map((c) => c.id)
    hr = hr.filter((h) => (h.situations || []).length === 0 || (h.situations || []).some((s) => ids.indexOf((s.category || { id: -1 }).id) !== -1))

    this.sendOk(ctx, {
      list: listFormated,
      allPersons: orderBy(
        hr.map((person) => {
          let situations = findAllSituations(person, this.dateSelected)
          if (situations.length === 0) {
            // if no situation in the past get to the future
            situations = findAllSituations(person, this.dateSelected, true, true)
          }
          const { currentSituation } = findSituation(person, this.dateSelected)
          let etp = (currentSituation && currentSituation.etp) || null
          if (etp < 0) {
            etp = 0
          }

          return {
            id: person.id,
            currentActivities: (currentSituation && currentSituation.activities) || [],
            lastName: person.lastName,
            firstName: person.firstName,
            isIn: false,
            dateStart: person.dateStart,
            dateEnd: person.dateEnd,
            situations: situations,
            etp,
            comment: person.comment,
            etpLabel: etp ? etpLabel(etp) : null,
            categoryName: situations.length && situations[0].category ? situations[0].category.label : '',
            category: situations.length && situations[0].category ? situations[0].category : null,
            categoryRank: situations.length && situations[0].category ? situations[0].category.rank : null,
            fonctionRank: situations.length && situations[0].fonction ? situations[0].fonction.rank : null,
            fonction: situations.length && situations[0].fonction ? situations[0].fonction : null,
            indisponibilities: person.indisponibilities,
            updatedAt: person.updatedAt,
          }
        }),
        ['categoryRank', 'fonctionRank', 'lastName'],
      ),
    })
  }

  /**
   * Interface de la liste des fiches d'une juridiction
   * @param {*} backupId
   * @param {*} date
   * @param {*} contentieuxId
   */
  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.number().required(),
      date: Types.date().required(),
      contentieuxId: Types.number(),
    }),
    accesses: [Access.isLogin],
  })
  async lightFilterList(ctx) {
    let { backupId, date, contentieuxId } = this.body(ctx)

    await this.assertBackupAccess(ctx, backupId)

    date = today(date)

    let hr = await loadOrWarmHR(backupId, this.models, ctx.state.user.id)

    const preformatedAllHumanResource = preformatHumanResources(hr, date)
    const categories = getCategoriesIdByUserAccess(ctx.state.user)
    let list = await getHumanRessourceList(preformatedAllHumanResource, [contentieuxId], undefined, categories, date)

    this.sendOk(ctx, list)
  }

  /**
   * Interface des détails d'une fiche
   */
  @Route.Get({
    path: 'read-hr/:hrId',
    accesses: [Access.canVewHR],
  })
  async readHr(ctx) {
    const { hrId } = ctx.params

    await this.assertHrAccess(ctx, hrId)
    this.sendOk(ctx, await this.model.getHrDetails(hrId))
  }

  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.number().required(),
    }),
    accesses: [Access.canVewHR],
  })
  async logVentilationView(ctx) {
    const { backupId } = this.body(ctx)

    await this.assertBackupAccess(ctx, backupId)
    await this.writeLog(ctx, EXECUTE_VENTILATION, { backupId })
  }

  @Route.Post({
    bodyType: Types.object().keys({
      hrId: Types.number().required(),
    }),
    accesses: [Access.canVewHR],
  })
  async logHumanResourceView(ctx) {
    const { hrId } = this.body(ctx)
    await this.assertHrAccess(ctx, hrId)
    await this.writeLog(ctx, HUMAN_RESOURCE_PAGE_LOAD, { hrId })
  }

  @Route.Post({
    bodyType: Types.object().keys({
      hrId: Types.number().required(),
      dateStart: Types.any(),
      categoryId: Types.number(),
      fonctionId: Types.number(),
      etp: Types.any(),
    }),
    accesses: [Access.canVewHR],
  })
  async logSituationSave(ctx) {
    const { hrId, dateStart, categoryId, fonctionId, etp } = this.body(ctx)
    await this.assertHrAccess(ctx, hrId)
    await this.writeLog(ctx, HUMAN_RESOURCE_NEW_SITUATION_SAVED, { hrId, dateStart, categoryId, fonctionId, etp })
  }

  @Route.Post({
    bodyType: Types.object().keys({
      hrId: Types.number().required(),
      situationId: Types.number().required(),
      dateStart: Types.any(),
      categoryId: Types.number(),
      fonctionId: Types.number(),
      etp: Types.any(),
    }),
    accesses: [Access.canVewHR],
  })
  async logSituationUpdate(ctx) {
    const { hrId, situationId, dateStart, categoryId, fonctionId, etp } = this.body(ctx)
    await this.assertHrAccess(ctx, hrId)
    await this.writeLog(ctx, HUMAN_RESOURCE_SITUATION_UPDATED, { hrId, situationId, dateStart, categoryId, fonctionId, etp })
  }

  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.number().required(),
      date: Types.date().required(),
    }),
    accesses: [Access.canVewHR],
  })
  async logVentilationDateChange(ctx) {
    const { backupId, date } = this.body(ctx)

    await this.assertBackupAccess(ctx, backupId)
    await this.writeLog(ctx, VENTILATION_DATE_CHANGE, { backupId, date })
  }

  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.number().required(),
      categoryId: Types.number().required(),
      selected: Types.boolean().required(),
    }),
    accesses: [Access.canVewHR],
  })
  async logVentilationCategoryChange(ctx) {
    const { backupId, categoryId, selected } = this.body(ctx)

    await this.assertBackupAccess(ctx, backupId)
    await this.writeLog(ctx, VENTILATION_CATEGORY_CHANGE, { backupId, categoryId, selected })
  }

  @Route.Post({
    bodyType: Types.object().keys({
      backupId: Types.number().required(),
      sort: Types.any(),
      order: Types.any(),
      display: Types.any(),
      filterValues: Types.any(),
      filterIndispoValues: Types.any(),
      referentielIds: Types.any(),
      subReferentielIds: Types.any(),
    }),
    accesses: [Access.canVewHR],
  })
  async logVentilationOptionsChange(ctx) {
    const { backupId, ...changes } = this.body(ctx)

    await this.assertBackupAccess(ctx, backupId)
    await this.writeLog(ctx, VENTILATION_CATEGORY_CHANGE, { backupId, ...changes })
  }

  /**
   * Interface de suppression d'une situation d'une fiche (For test only)
   */
  @Route.Post({
    bodyType: Types.object().keys({
      agentId: Types.number().required(),
      situationId: Types.number(),
    }),
    accesses: [Access.canEditHR],
  })
  async copyAgent(ctx) {
    const { agentId, situationId } = this.body(ctx)

    await this.assertHrAccess(ctx, agentId)
    this.sendOk(ctx, await this.model.copyAgent(agentId, situationId))
  }
}
