import { assert } from 'chai'
import { planActivityImport } from '../../src/utils/activities'

const codes = { '7.1.': 10, '7.2.': 11 }

describe("plan d'import d'activité (écriture en lot)", () => {
  it('ignore les lignes sans code, au code inconnu ou sans période', () => {
    const plan = planActivityImport(
      [
        { code_import: '', periode: '202610', entrees: '1' },
        { code_import: '9.9.', periode: '202610', entrees: '1' },
        { code_import: '7.1.', periode: '', entrees: '1' },
      ],
      codes,
      [],
      3,
    )
    assert.deepEqual(plan.counts, { created: 0, updated: 0, unchanged: 0, ignored: 3 })
    assert.strictEqual(plan.minDate, null)
    assert.lengthOf(plan.toCreate, 0)
  })

  it('crée, met à jour ou laisse inchangé comme la boucle ligne à ligne', () => {
    const existing = [
      { id: 1, periode: new Date(2026, 9, 1), contentieux_id: 10, original_entrees: 5, original_sorties: 6, original_stock: 7 },
      { id: 2, periode: new Date(2026, 9, 1), contentieux_id: 11, original_entrees: 1, original_sorties: 2, original_stock: 3 },
    ]
    const plan = planActivityImport(
      [
        { code_import: '7.1.', periode: '202610', entrees: '5', sorties: '6', stock: '7' },
        { code_import: '7.2.', periode: '202610', entrees: '1', sorties: '2', stock: '30' },
        { code_import: '7.1.', periode: '202609', entrees: '8', sorties: '-', stock: '' },
      ],
      codes,
      existing,
      3,
    )

    assert.deepEqual(plan.counts, { created: 1, updated: 1, unchanged: 1, ignored: 0 })
    assert.deepEqual(plan.toUpdate, [{ id: 2, original_entrees: 1, original_sorties: 2, original_stock: 30 }])
    assert.lengthOf(plan.toCreate, 1)
    assert.strictEqual(plan.toCreate[0].hr_backup_id, 3)
    assert.strictEqual(plan.toCreate[0].contentieux_id, 10)
    assert.strictEqual(plan.toCreate[0].original_entrees, 8)
    assert.strictEqual(plan.toCreate[0].original_sorties, null)
    assert.strictEqual(plan.toCreate[0].original_stock, null)
    // La date minimale compte aussi les lignes inchangées.
    assert.strictEqual(plan.minDate.getTime(), new Date(2026, 8).getTime())
  })

  it("une ligne répétée sur le même mois garde ses dernières valeurs, avec une seule création", () => {
    const plan = planActivityImport(
      [
        { code_import: '7.1.', periode: '202610', entrees: '1', sorties: '1', stock: '1' },
        { code_import: '7.1.', periode: '202610', entrees: '2', sorties: '2', stock: '2' },
      ],
      codes,
      [],
      3,
    )
    assert.lengthOf(plan.toCreate, 1)
    assert.strictEqual(plan.toCreate[0].original_entrees, 2)
    assert.lengthOf(plan.toUpdate, 0)
  })

  it('compare au mois entier, comme le BETWEEN début / fin de mois', () => {
    const existing = [{ id: 4, periode: new Date(2026, 9, 15, 13), contentieux_id: 10, original_entrees: 1, original_sorties: 1, original_stock: 1 }]
    const plan = planActivityImport([{ code_import: '7.1.', periode: '2026-10', entrees: '1', sorties: '1', stock: '1' }], codes, existing, 3)
    assert.deepEqual(plan.counts, { created: 0, updated: 0, unchanged: 1, ignored: 0 })
  })

  it('avec deux activités sur le même mois, met à jour la plus ancienne', () => {
    const existing = [
      { id: 9, periode: new Date(2026, 9, 1), contentieux_id: 10, original_entrees: 0, original_sorties: 0, original_stock: 0 },
      { id: 5, periode: new Date(2026, 9, 1), contentieux_id: 10, original_entrees: 0, original_sorties: 0, original_stock: 0 },
    ]
    const plan = planActivityImport([{ code_import: '7.1.', periode: '202610', entrees: '1', sorties: '1', stock: '1' }], codes, existing, 3)
    assert.deepEqual(plan.toUpdate.map((row) => row.id), [5])
  })
})
