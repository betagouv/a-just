/**
 * Gestion des groupes
 */
import { Op } from 'sequelize'
import { countBy, orderBy } from 'lodash'
import { EXCLUDED_TJ_TYPES } from '../constants/juridiction-type'

export default (sequelizeInstance, Model) => {
  /**
   * Récupération de la liste des groupes
   * @returns
   */
  Model.listGroups = async () => {
    const groups = await Model.findAll({
      attributes: ['id', 'label'],
      order: [['label', 'ASC']],
      raw: true,
    })

    const backups = await Model.models.HRBackups.findAll({
      attributes: ['id', 'label', 'group_id', 'group_id_rank'],
      include: [{
        attributes: ['type'],
        model: Model.models.TJ,
        required: false,
      }],
      where: {
        group_id: { [Op.ne]: null },
      },
      order: [
        ['group_id_rank', 'ASC'],
        ['label', 'ASC'],
      ],
      raw: true,
    })

    const backupsWithoutTpi = backups.filter((backup) => !EXCLUDED_TJ_TYPES.includes(backup['TJ.type']))

    return groups.map((group) => ({
      id: group.id,
      label: group.label,
      backups: backupsWithoutTpi
        .filter((backup) => backup.group_id === group.id)
      //.map((backup) => ({ id: backup.id, label: backup.label })),
    }))
  }

  Model.listHrbackupAlone = async () => {
    const hrbackupAlone = await Model.models.HRBackups.findAll({
      attributes: ['id', 'label'],
      include: [{
        attributes: ['type'],
        model: Model.models.TJ,
        required: false,
      }],
      where: {
        group_id: null,
      },
      order: [
        ['group_id_rank', 'ASC'],
        ['label', 'ASC'],
      ],
      raw: true,
    })

    return hrbackupAlone.filter((backup) => !EXCLUDED_TJ_TYPES.includes(backup['TJ.type']))
  }

  /**
   * Liste des groupes de juridictions accessibles à un utilisateur,
   * ainsi que ses juridictions qui n'appartiennent à aucun groupe.
   * Chaque groupe indique via `fullAccess` si l'utilisateur a accès à toutes
   * ses juridictions (actives), condition pour lui proposer la vue arrondissement.
   * @param {*} userId
   * @returns
   */
  Model.listGroupsForUser = async (userId) => {
    const adminLocalIds = await Model.models.Users.getUserAdminLocal(userId)
    const backups = (await Model.models.HRBackups.list(userId)).map((backup) => ({
      ...backup,
      isAdminLocal: adminLocalIds.includes(backup.id),
    }))

    const groupsById = new Map()
    const backupsWithoutGroup = []

    backups.forEach((backup) => {
      const group = (backup.groups || [])[0]

      if (!group) {
        backupsWithoutGroup.push(backup)
        return
      }

      if (!groupsById.has(group.id)) {
        groupsById.set(group.id, { id: group.id, label: group.label, backups: [] })
      }

      groupsById.get(group.id).backups.push(backup)
    })

    // même filtre que HRBackups.list : une juridiction dont le TJ est désactivé
    // n'est accessible à personne, elle ne compte donc pas dans le groupe
    const groupIds = Array.from(groupsById.keys())
    let allGroupBackups = groupIds.length
      ? await Model.models.HRBackups.findAll({
        attributes: ['id', 'group_id'],
        where: { group_id: { [Op.in]: groupIds } },
        include: [
          {
            attributes: ['id', 'enabled', 'type'],
            model: Model.models.TJ,
            required: false,
          },
        ],
        raw: true,
      })
      : []

    allGroupBackups = allGroupBackups.filter((backup) => !EXCLUDED_TJ_TYPES.includes(backup['TJ.type']))
    const enabledBackupsByGroup = countBy(
      allGroupBackups.filter((backup) => backup['TJ.id'] == null || backup['TJ.enabled']),
      'group_id',
    )
    return {
      groups: orderBy(
        Array.from(groupsById.values()).map((group) => {
          const backups = orderBy(group.backups, ['groupIdRank', 'label'])
          return {
            ...group,
            backups,
            fullAccess: group.backups.length >= (enabledBackupsByGroup[group.id] || 0),
            isAdminLocal: backups.some((backup) => backup.isAdminLocal),
          }
        }),
        'label',
      ),
      backupsWithoutGroup: orderBy(backupsWithoutGroup, 'label'),
    }
  }

  Model.assignHrBackups = async (groupId, backupIds) => {
    for (let i = 0; i < backupIds.length; i++) {
      await Model.models.HRBackups.update(
        {
          group_id: groupId,
          group_id_rank: i,
        },
        { where: { id: backupIds[i] } },
      )
    }
  }

  Model.createGroup = async (label) => {
    const group = await Model.create({ label })
    return { id: group.id, label: group.label, backups: [] }
  }

  Model.updateGroup = async (groupId, label) => {
    const group = await Model.findOne({ where: { id: groupId } })
    if (!group) {
      return null
    }
    await group.update({ label })
    return true
  }

  Model.removeGroup = async (groupId) => {
    await Model.models.HRBackups.update(
      {
        group_id: null,
        group_id_rank: null,
      },
      { where: { group_id: groupId } },
    )

    const group = await Model.findOne({ where: { id: groupId } })
    if (group) {
      await group.destroy()
    }

    return true
  }

  Model.getGroupsByBackupId = async (backupId, userId) => {
    if (backupId < 0) {
      const group = await Model.findOne({ where: { id: backupId * -1 }, raw: true })
      if (!group) {
        return null
      }

      return {
        id: group.id,
        label: group.label,
        backups: await Model.models.HRBackups.getBackupsInSameGroup(backupId),
      }
    }

    // récupére le groupe de la juridition
    const backup = await Model.models.HRBackups.findOne({ where: { id: backupId }, raw: true })

    if (!backup) {
      return null
    }

    // on récupère le contenu du groupe
    const group = await Model.findOne({ where: { id: backup.group_id }, raw: true })
    if (!group) {
      return null
    }

    return {
      id: group.id,
      label: group.label,
      backups: await Model.models.HRBackups.getBackupsInSameGroup(backupId),
    }
  }

  return Model
}
