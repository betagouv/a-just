import { Op } from 'sequelize'
const { isCa } = require('../../../utils/ca')

/**
 * CA uniquement : le seeder 202510061030-add-juridiction-to-tj a relié les lignes TJ des CA
 * à leur juridiction (backup_id) sans les activer (enabled = false par défaut).
 * HRBackups.list masque alors ces juridictions, même aux utilisateurs qui y ont accès.
 * On active uniquement les lignes reliées à une juridiction existante à laquelle
 * au moins un utilisateur a accès, comme le ferait le bouton "Actif" de l'admin.
 */
module.exports = {
  up: async (queryInterface, Sequelize, models) => {
    if (!isCa()) {
      return
    }

    const tjs = await models.TJ.findAll({
      attributes: ['id', 'backup_id'],
      where: {
        backup_id: { [Op.ne]: null },
        enabled: false,
      },
      raw: true,
    })

    for (const tj of tjs) {
      const backup = await models.HRBackups.findOne({
        attributes: ['id'],
        where: { id: tj.backup_id },
        include: [
          {
            attributes: ['id'],
            model: models.UserVentilations,
            required: true,
          },
        ],
        raw: true,
      })

      if (!backup) {
        continue
      }

      await models.TJ.update({ enabled: true }, { where: { id: tj.id } })
    }
  },
  down: (/*queryInterface, Sequelize*/) => { },
}
