import { Op } from 'sequelize'
import { USER_ROLE_ADMIN, USER_ROLE_SUPER_ADMIN, USER_ROLE_TEAM } from '../constants/roles'
import { EXCLUDED_TJ_TYPES } from '../constants/juridiction-type'
import { groupBy, orderBy } from 'lodash'
import { isTj } from '../utils/ca'

/**
 * Liste des juridctions auquels ont accès les utilisateur
 */

export default (sequelizeInstance, Model) => {
  /**
   * List des juridictions affectés d'un utilisateur
   * @param {*} userId
   * @returns
   */
  Model.list = async (userId) => {
    const userVentilations = await Model.models.UserVentilations.findAll({
      attributes: ['id'],
      where: {
        user_id: userId,
      },
      include: [
        {
          attributes: ['id'],
          model: Model.models.HRBackups,
          required: true,
          include: [
            {
              attributes: ['id', 'enabled', 'type'],
              model: Model.models.TJ,
              required: false,
            }
          ]
        }
      ],
      raw: true,
    })

    const backupsWithoutTpi = userVentilations.filter((item) => !EXCLUDED_TJ_TYPES.includes(item['HRBackup.TJ.type']))

    const listAll = await Model.findAll({
      attributes: ['id', 'label', ['updated_at', 'date'], 'jirs', 'stat_exclusion', 'group_id_rank'],
      where: {
        id: {
          [Op.in]: backupsWithoutTpi
            .filter((item) => item['HRBackup.TJ.id'] == null || item['HRBackup.TJ.enabled'])
            .map((item) => item['HRBackup.id']),
        },
      },
      include: [
        {
          attributes: ['id', 'label'],
          model: Model.models.Groups,
        },
      ],
      order: [['label', 'asc']],
      raw: true,
    })

    const list = []
    const groups = groupBy(listAll, 'id')
    for (const [key, value] of Object.entries(groups)) {
      list.push({
        id: +key,
        label: value[0].label,
        date: value[0].date,
        jirs: value[0].jirs,
        stat_exclusion: value[0].stat_exclusion,
        groupIdRank: value[0].group_id_rank,
        groups: value.filter((item) => item['Group.id'] !== null).map((item) =>
        ({
          id: item['Group.id'],
          label: item['Group.label'],
        })
        ),
      })
    }

    return orderBy(list, 'label')
  }

  /**
   * Suppression d'une juridiction
   * @param {*} backupId
   */
  Model.removeBackup = async (backupId) => {
    const backup = await Model.findOne({
      where: {
        id: backupId,
      },
      raw: true,
    })

    if (backup) {
      let hrList = await Model.models.HumanResources.findAll({
        where: {
          backup_id: backupId,
        },
        raw: true,
      })

      for (let x = 0; x < hrList.length; x++) {
        const hrId = hrList[x].id
        await Model.models.HRSituations.destroy({
          where: { human_id: hrId },
        })

        await Model.models.HRIndisponibilities.destroy({
          where: { hr_id: hrId },
        })
      }

      await Model.models.HumanResources.destroy({
        where: {
          backup_id: backupId,
        },
      })

      await Model.models.Activities.destroy({
        where: {
          hr_backup_id: backupId,
        },
      })

      await Model.models.UserVentilations.destroy({
        where: {
          hr_backup_id: backupId,
        },
      })

      await Model.destroy({
        where: {
          id: backupId,
        },
      })
    }
  }

  /**
   * Copie d'un juridicition
   * @param {*} backupId
   * @param {*} backupName
   * @returns
   */
  Model.duplicateBackup = async (backupId, backupName, copyAct = false, statExclusion = false) => {
    const backup = await Model.findOne({
      where: {
        id: backupId,
      },
      raw: true,
    })

    if (backup) {
      // Creation d'un BACKUP
      delete backup.id
      const backupCreated = await Model.create({
        ...backup,
        label: backupName,
        stat_exclusion: statExclusion,
      })
      const newBackupId = backupCreated.dataValues.id

      // Création d'un TJ ou CA IELST
      const tjCreated = await models.TJ.create({
        i_elst: 0,
        label: backupName,
        latitude: 0,
        longitude: 0,
        population: 0,
        enabled: false,
        type: 'TGI',
      })

      const newTJId = tjCreated.dataValues.id

      if (isTj()) {
        let subJuridictions = null
        let tj = null
        const attributes = ['id', 'i_elst', 'label', 'type', 'parent_id']
        tj = await models.TJ.findOne({
          attributes,
          where: {
            label: backup.label,
          },
          raw: true,
        })

        if (tj) {
          subJuridictions = await models.TJ.findAll({
            attributes,
            where: {
              parent_id: tj.id,
            },
            raw: true,
          })

          for (let i = 0; i < subJuridictions.length; i++) {
            await models.TJ.create({
              i_elst: 0,
              label: subJuridictions[i]['type'] + ' ' + i,
              latitude: 0,
              longitude: 0,
              population: 0,
              enabled: false,
              type: subJuridictions[i]['type'],
              parent_id: newTJId,
            })
          }
        }
      }

      // Recherche de HR
      let hrList = await Model.models.HumanResources.findAll({
        where: {
          backup_id: backupId,
        },
        raw: true,
      })

      hrList = orderBy(hrList, 'last_name')

      for (let x = 0; x < hrList.length; x++) {
        // Pour chaque HR
        const hrId = hrList[x].id
        delete hrList[x].id
        delete hrList[x]['first_name']
        delete hrList[x]['last_name']
        delete hrList[x]['matricule']
        delete hrList[x]['juridiction']

        // Création de HR
        const newHR = await Model.models.HumanResources.create({
          ...hrList[x],
          first_name: '',
          last_name: x,
          backup_id: newBackupId,
        })

        // Recherche de situation pour chaque HR
        const situationList = await Model.models.HRSituations.findAll({
          where: {
            human_id: hrId,
          },
          raw: true,
        })

        for (let y = 0; y < situationList.length; y++) {
          // Pour chaque situation
          const situationId = situationList[y].id
          delete situationList[y].id

          let category = await models.HRCategories.findOne({
            where: {
              id: situationList[y]['category_id'],
            },
          })

          // Renommer la HR si pas magistrat
          if (category) await newHR.update({ first_name: category.dataValues.label })

          // Création d'une situation
          const newSituation = await Model.models.HRSituations.create({
            ...situationList[y],
            human_id: newHR.dataValues.id,
          })

          // Recherche de ventilation dans chaque situation
          const ventilationList = await Model.models.HRActivities.findAll({
            where: {
              hr_situation_id: situationId,
            },
            raw: true,
          })

          for (let z = 0; z < ventilationList.length; z++) {
            // Pour chaque ventilation
            delete ventilationList[z].id

            // Création d'une ventilation
            await Model.models.HRActivities.create({
              ...ventilationList[z],
              hr_situation_id: newSituation.dataValues.id,
            })
          }
        }
        // Recherche d'indispo
        const indispoList = await Model.models.HRIndisponibilities.findAll({
          where: {
            hr_id: hrId,
          },
          raw: true,
        })

        for (let y = 0; y < indispoList.length; y++) {
          // Pour chaque indispo
          delete indispoList[y].id

          // Création d'une indispo
          await Model.models.HRIndisponibilities.create({
            ...indispoList[y],
            hr_id: newHR.dataValues.id,
          })
        }
      }

      if (copyAct) {
        const activities = await Model.models.Activities.findAll({
          where: {
            hr_backup_id: backupId,
          },
          raw: true,
        })
        for (let w = 0; w < activities.length; w++) {
          delete activities[w].id
          await Model.models.Activities.create({
            ...activities[w],
            hr_backup_id: newBackupId,
          })
        }
      }

      return newBackupId
    } else {
      return null
    }
  }

  /**
   * Liste des juridictions
   * @returns
   */
  Model.getAll = async () => {
    const listAll = await Model.findAll({
      attributes: ['id', 'label', ['created_at', 'date']],
      order: [['label', 'asc']],
      include: [
        {
          attributes: [],
          model: Model.models.HRBackupsGroupsIds,
          include: [
            {
              required: true,
              attributes: ['label'],
              model: Model.models.HRBackupsGroups,
            },
          ],
        },
      ],
      raw: true,
    })

    const list = []
    const groups = groupBy(listAll, 'id')
    for (const [key, value] of Object.entries(groups)) {
      list.push({
        id: +key,
        label: value[0].label,
        date: value[0].date,
        groups: value.filter((item) => item['HRBackupsGroupsId.HRBackupsGroup.id'] !== null).map((item) =>
        ({
          id: item['HRBackupsGroupsId.HRBackupsGroup.id'],
          label: item['HRBackupsGroupsId.HRBackupsGroup.label'],
        })
        ),
      })
    }
    return orderBy(list, 'label')
  }

  /**
   * Control pour savoir si un utilisateur a accès à une juridiction id
   * @param {*} id
   * @param {*} userId
   * @returns
   */
  Model.haveAccess = async (id, userId) => {
    // si id > 0, c'est un backup id
    // si id < 0, c'est un group id
    if (id > 0) {
      const backup = await Model.findOne({
        where: {
          id,
        },
        attributes: ['id', 'label'],
        include: [
          {
            attributes: ['id'],
            model: Model.models.UserVentilations,
            required: true,
            where: {
              user_id: userId,
            },
          },
          {
            attributes: ['id', 'enabled'],
            model: Model.models.TJ,
            required: false,
          }
        ],
        raw: true,
      })

      if (!backup || (backup['TJ.id'] != null && !backup['TJ.enabled'])) {
        return false
      }

      return [id]
    } else if (id < 0) {
      const backup = await Model.models.HRBackups.findOne({
        attributes: ['id'],
        include: [{
          attributes: ['id'],
          model: Model.models.UserVentilations,
          required: true,
          where: {
            user_id: userId,
          },
        }],
        where: {
          group_id: id * -1,
        },
        raw: true,
      })

      if (!backup) {
        return []
      }

      return (await Model.models.HRBackups.findAll({
        attributes: ['id'],
        where: {
          group_id: id * -1,
        },
        raw: true,
      })).map((item) => item.id)
    }

    return []
  }

  /**
   * Juridictions du même groupe que la juridiction sélectionnée.
   * Sans groupe, retourne uniquement la juridiction sélectionnée.
   * Un identifiant négatif désigne l'arrondissement (id du groupe).
   * Les CPH et TPI sont exclus, comme dans les listes de groupes.
   * @param {*} backupId
   * @returns {Promise<{id: number, label: string}[]>}
   */
  Model.getBackupsInSameGroup = async (backupId) => {
    let groupId = null

    if (backupId < 0) {
      groupId = backupId * -1
    } else {
      const backup = await Model.findOne({
        attributes: ['id', 'label', 'group_id'],
        where: { id: backupId },
        raw: true,
      })

      if (!backup) {
        return []
      }

      if (!backup.group_id) {
        return [{ id: backup.id, label: backup.label }]
      }

      groupId = backup.group_id
    }

    const backups = await Model.findAll({
      attributes: ['id', 'label'],
      include: [{
        attributes: ['type'],
        model: Model.models.TJ,
        required: false,
      }],
      where: {
        group_id: groupId,
      },
      order: [
        ['group_id_rank', 'ASC'],
        ['label', 'ASC'],
      ],
      raw: true,
    })

    return backups
      .filter((item) => !EXCLUDED_TJ_TYPES.includes(item['TJ.type']))
      .map((item) => ({ id: item.id, label: item.label }))
  }

  /**
   * Création ou récupération d'une juridiction par son nom
   * @param {*} juridictionName
   * @returns
   */
  Model.findOrCreateLabel = async (juridictionName, backupId = null, newLabel = null, autoCreateTj = true) => {
    let find = null
    if (backupId) {
      find = await Model.findOne({
        where: {
          id: backupId,
        },
      })
    } else {
      find = await Model.findOne({
        attributes: ['id'],
        where: {
          label: juridictionName,
        },
      })
    }

    if (!find) {
      const newElement = await Model.create({
        label: newLabel || juridictionName,
      })
      if (autoCreateTj) {
        await Model.models.TJ.addIELST(0, newLabel || juridictionName, null, null, null, newElement.dataValues.id, true)
      }
      return newElement.dataValues.id
    } else {
      await find.update({
        label: newLabel || juridictionName,
      })
    }

    return find.dataValues.id
  }

  /**
   * Récupération d'une juridiction par son nom
   * @param {*} juridictionName
   * @returns
   */
  Model.findByLabel = async (juridictionName) => {
    // TODO REMOVE, passer par le backup_id
    const find = await Model.findOne({
      attributes: ['id'],
      where: {
        label: juridictionName,
      },
      raw: true,
    })

    if (!find) {
      return null
    }

    return find.id
  }

  /**
   * Récupération d'une juridiction par son id
   * @param {*} id
   * @returns
   */
  Model.findById = async (id) => {
    const find = await Model.findOne({
      attributes: ['label', 'jirs'],
      where: { id },
      raw: true,
    })

    if (!find) {
      return null
    }

    return find.label
  }

  /**
   * Ajouter les accès aux membres de l'équipe à la juridiction lors de la création d'une juridiction
   * @param {*} juridicitionId
   */
  Model.addUserAccessToTeam = async (juridicitionId) => {
    const usersAffected = (
      await Model.models.UserVentilations.findAll({
        where: {
          hr_backup_id: juridicitionId,
        },
        raw: true,
      })
    ).map((s) => s.user_id)

    const users = await Model.models.Users.findAll({
      where: {
        role: [USER_ROLE_ADMIN, USER_ROLE_SUPER_ADMIN, USER_ROLE_TEAM],
        id: {
          [Op.notIn]: usersAffected,
        },
      },
      raw: true,
    })

    for (let i = 0; i < users.length; i++) {
      await Model.models.UserVentilations.pushVentilation(users[i].id, juridicitionId)
    }
  }

  return Model
}
