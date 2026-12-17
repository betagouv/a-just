import { Op } from 'sequelize'
import { EXCLUDED_TJ_TYPES } from '../../../constants/juridiction-type'

/**
 * Un utilisateur qui a déjà accès à une juridiction d'un arrondissement
 * reçoit l'accès à toutes les juridictions de cet arrondissement.
 * Les CPH et TPI ne font pas partie de l'arrondissement.
 * Les accès déjà présents ne sont pas recréés.
 */
module.exports = {
  up: async (queryInterface, Sequelize, models) => {
    const backups = await models.HRBackups.findAll({
      attributes: ['id', 'group_id'],
      where: {
        group_id: { [Op.ne]: null },
      },
      include: [
        {
          attributes: ['type'],
          model: models.TJ,
          required: false,
        },
      ],
      raw: true,
    })

    const backupIdsByGroup = new Map()
    for (const backup of backups) {
      if (EXCLUDED_TJ_TYPES.includes(backup['TJ.type'])) {
        continue
      }

      const ids = backupIdsByGroup.get(backup.group_id) || []
      ids.push(backup.id)
      backupIdsByGroup.set(backup.group_id, ids)
    }

    const backupToGroup = new Map()
    for (const [groupId, ids] of backupIdsByGroup) {
      for (const id of ids) {
        backupToGroup.set(id, groupId)
      }
    }

    const ventilations = await models.UserVentilations.findAll({
      attributes: ['user_id', 'hr_backup_id'],
      raw: true,
    })

    const ownedByUser = new Map()
    const groupsByUser = new Map()

    for (const ventilation of ventilations) {
      let owned = ownedByUser.get(ventilation.user_id)
      if (!owned) {
        owned = new Set()
        ownedByUser.set(ventilation.user_id, owned)
      }
      owned.add(ventilation.hr_backup_id)

      const groupId = backupToGroup.get(ventilation.hr_backup_id)
      if (groupId == null) {
        continue
      }

      let groups = groupsByUser.get(ventilation.user_id)
      if (!groups) {
        groups = new Set()
        groupsByUser.set(ventilation.user_id, groups)
      }
      groups.add(groupId)
    }

    const toCreate = []
    const usersUpdated = new Set()

    for (const [userId, groupIds] of groupsByUser) {
      const owned = ownedByUser.get(userId)
      for (const groupId of groupIds) {
        for (const backupId of backupIdsByGroup.get(groupId)) {
          if (owned.has(backupId)) {
            continue
          }

          owned.add(backupId)
          usersUpdated.add(userId)
          toCreate.push({
            user_id: userId,
            hr_backup_id: backupId,
          })
        }
      }
    }

    const chunkSize = 1000
    for (let i = 0; i < toCreate.length; i += chunkSize) {
      await models.UserVentilations.bulkCreate(toCreate.slice(i, i + chunkSize))
    }

    console.log(`Arrondissements : ${toCreate.length} accès ajoutés pour ${usersUpdated.size} utilisateurs`)
  },
  down: (/*queryInterface, Sequelize*/) => {},
}
