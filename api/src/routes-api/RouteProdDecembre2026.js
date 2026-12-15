/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 * Supprimer cette route et le dossier src/prod-decembre-2026 une fois la mise en production terminée.
 */
import config from 'config'
import Route, { Access } from './Route'
import { Types } from '../utils/types'
import { readEffectifFile } from '../prod-decembre-2026/import-effectifs'
import { importAgentBatch } from '../prod-decembre-2026/import-effectifs-run'
import { setCacheValue } from '../utils/redis'
import { invalidateBackup } from '../utils/hrExtractorCache'
import { invalidateAjustBackup } from '../utils/hrExtAjustCache'

@Route.Route({
  routeBase: 'prod-decembre-2026',
})
class RouteProdDecembre2026 extends Route {
  /**
   * Lit le fichier et ne garde que les lignes dont le codejur commence par TPR.
   * @param {*} file
   */
  @Route.Post({
    bodyType: Types.object().keys({
      file: Types.string().required(),
    }),
    accesses: [Access.isSuperAdmin],
  })
  async prepareImportEffectifs(ctx) {
    const { file } = this.body(ctx)
    try {
      this.sendOk(ctx, await readEffectifFile(file))
    } catch (error) {
      ctx.throw(400, error?.message || 'Fichier illisible')
    }
  }

  /**
   * Traite un lot d'agents TPR : déplacement des contentieux ou création sur le TPRX.
   * @param {*} rows
   */
  @Route.Post({
    bodyType: Types.object().keys({
      rows: Types.string().required(),
      simulate: Types.boolean(),
      simulated: Types.string(),
    }),
    accesses: [Access.isSuperAdmin],
  })
  async processImportEffectifs(ctx) {
    const { rows, simulate, simulated } = this.body(ctx)
    let agents
    let planned = []
    try {
      agents = JSON.parse(rows)
      if (simulated) planned = JSON.parse(simulated)
    } catch (error) {
      ctx.throw(400, 'Lot d’agents illisible')
    }

    try {
      this.sendOk(ctx, await importAgentBatch(this.models, agents, config.frontUrl, {
        simulate: simulate === true,
        simulated: planned,
      }))
    } catch (error) {
      ctx.throw(400, error?.message || 'Import impossible')
    }
  }

  /**
   * Recalcule le cache des juridictions touchées par l'import.
   * @param {*} backupIds
   */
  @Route.Post({
    bodyType: Types.object().keys({
      backupIds: Types.array().required(),
    }),
    accesses: [Access.isSuperAdmin],
  })
  async finalizeImportEffectifs(ctx) {
    const { backupIds } = this.body(ctx)
    const unique = [...new Set((backupIds || []).map(Number).filter((id) => id > 0))]

    for (const backupId of unique) {
      try {
        const hr = await this.models.HumanResources.getCurrentHrNew(backupId)
        await setCacheValue(backupId, hr, 'hrBackup', 3600)
        await invalidateBackup(backupId)
        await invalidateAjustBackup(backupId)
      } catch (error) {
        console.error(`Cache RH ${backupId} non rafraîchi`, error)
      }
    }

    this.sendOk(ctx, { backupIds: unique })
  }
}

export default RouteProdDecembre2026
