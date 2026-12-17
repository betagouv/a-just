import { assert } from 'chai'
import { calculMainValuesFromChilds, manualActivityStock, periodeFromImport, toActivityNumber } from '../../src/utils/activities'

describe('totaux parent lors de l import d activite', () => {
  it('accepte les cellules vides ou formatées du fichier', () => {
    assert.strictEqual(toActivityNumber('-'), null)
    assert.strictEqual(toActivityNumber(''), null)
    assert.strictEqual(toActivityNumber('null'), null)
    assert.strictEqual(toActivityNumber('32.0'), 32)
    assert.strictEqual(toActivityNumber('1 234'), 1234)
    assert.strictEqual(toActivityNumber('1548,0'), 1548)
    assert.strictEqual(toActivityNumber(0), 0)
    assert.strictEqual(toActivityNumber('-5'), -5)
  })

  it('conserve un stock saisi, y compris 0, et ignore une suppression', () => {
    assert.strictEqual(manualActivityStock(null), undefined)
    assert.strictEqual(manualActivityStock(undefined), undefined)
    assert.strictEqual(manualActivityStock(''), undefined)
    assert.strictEqual(manualActivityStock(0), 0)
    assert.strictEqual(manualActivityStock('42.9'), 42)
    assert.strictEqual(manualActivityStock(-3), 0)
  })

  it('lit le mois sur les deux derniers caractères', () => {
    const periode = periodeFromImport('2026-10')
    assert.strictEqual(periode.getFullYear(), 2026)
    assert.strictEqual(periode.getMonth(), 9)
    assert.strictEqual(periodeFromImport(''), null)
    assert.strictEqual(periodeFromImport('2026-10-31'), null)
  })

  it('somme les valeurs logiciel même quand elles arrivent en texte', () => {
    const rows = [
      { contentieux_id: '441', entrees: null, original_entrees: '0', sorties: null, original_sorties: '0', stock: null, original_stock: '1' },
      { contentieux_id: '442', entrees: null, original_entrees: '32', sorties: null, original_sorties: '34', stock: null, original_stock: '378' },
      { contentieux_id: '444', entrees: null, original_entrees: '4', sorties: null, original_sorties: '3', stock: null, original_stock: '134' },
      { contentieux_id: '555', entrees: null, original_entrees: '6', sorties: null, original_sorties: '33', stock: null, original_stock: null },
    ]
    const refs = rows.map((row) => ({ id: Number(row.contentieux_id), compter: true }))
    refs.push({ id: 999, compter: false })

    const totals = calculMainValuesFromChilds(
      [...rows, { contentieux_id: 999, entrees: null, original_entrees: '1000', sorties: null, original_sorties: '1000', stock: null, original_stock: '1000' }],
      refs,
    )

    assert.strictEqual(totals.entrees, null)
    assert.strictEqual(totals.original_entrees, 42)
    assert.strictEqual(totals.sorties, null)
    assert.strictEqual(totals.original_sorties, 70)
    assert.strictEqual(totals.stock, null)
    assert.strictEqual(totals.original_stock, 513)
  })

  it('laisse un contentieux 100. hors du total parent même s il est coché Compter', () => {
    const rows = [
      { contentieux_id: 91, entrees: 10, original_entrees: 10, sorties: 4, original_sorties: 4, stock: 6, original_stock: 6 },
      { contentieux_id: 100, entrees: 237, original_entrees: 237, sorties: 1, original_sorties: 1, stock: 3, original_stock: 3 },
    ]
    const refs = [
      { id: 91, compter: true, code_import: '9.1.' },
      { id: 100, compter: true, code_import: '100.9.1.' },
    ]

    const totals = calculMainValuesFromChilds(rows, refs)

    assert.strictEqual(totals.entrees, 10)
    assert.strictEqual(totals.original_entrees, 10)
    assert.strictEqual(totals.sorties, 4)
    assert.strictEqual(totals.original_sorties, 4)
    assert.strictEqual(totals.stock, 6)
    assert.strictEqual(totals.original_stock, 6)
  })
})
