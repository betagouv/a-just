import { assert } from 'chai'
import { _buildSumTab } from '../../src/utils/extractor'

const JAN = new Date(2025, 0, 1).getTime()
const FEB = new Date(2025, 1, 1).getTime()

const activity = (id, periode, values = {}) => ({
  periode,
  entrees: null,
  sorties: null,
  stock: null,
  originalEntrees: null,
  originalSorties: null,
  originalStock: null,
  contentieux: { id },
  ...values,
})

const social = {
  id: 1,
  label: 'Contentieux Social',
  code_import: '1',
  childrens: [
    { id: 11, compter: true, label: 'Départage', code_import: '1.1' },
    { id: 12, compter: false, label: 'Référés', code_import: '1.2' },
    { id: 13, compter: null, label: 'Ancien', code_import: '1.3' },
    { id: 14, compter: true, label: 'Autres', code_import: '1.4' },
  ],
}

describe('onglet total de l extracteur d activité', () => {
  const activities = [
    activity(11, JAN, { entrees: null, originalEntrees: 40, sorties: 10, originalSorties: 10, stock: null, originalStock: 5 }),
    activity(11, FEB, { entrees: 3, originalEntrees: 3, sorties: 10, originalSorties: 10, stock: 8, originalStock: 8 }),
    activity(12, JAN, { originalEntrees: 100, originalSorties: 1, originalStock: 50 }),
    activity(13, JAN, { originalEntrees: 7, originalSorties: 7, originalStock: 7 }),
    activity(14, JAN, { entrees: 0, originalEntrees: 2, sorties: 0, originalSorties: 0, stock: 4, originalStock: 1 }),
  ]
  const sum = _buildSumTab(activities, [social, ...social.childrens])
  const row = (id) => sum.find((item) => item.idReferentiel === id)

  it('somme les ajustements sans reprendre la valeur logiciel absente', () => {
    const departage = row(11)

    assert.strictEqual(departage.entrees, 3)
    assert.strictEqual(departage.originalEntrees, 43)
    assert.strictEqual(departage.sorties, 20)
    assert.strictEqual(departage.originalSorties, 20)
    assert.strictEqual(departage.stock, 8)
    assert.strictEqual(departage.originalStock, 8)
  })

  it('limite le total parent aux sous-contentieux cochés Compter', () => {
    const parent = row(1)

    assert.strictEqual(parent.entrees, 3)
    assert.strictEqual(parent.originalEntrees, 45)
    assert.strictEqual(parent.sorties, 20)
    assert.strictEqual(parent.originalSorties, 20)
    assert.strictEqual(parent.stock, 8)
    assert.strictEqual(parent.originalStock, 8)
    assert.strictEqual(parent.contentieux.label, 'Contentieux Social')
  })

  it('conserve la ligne d un sous-contentieux non compté', () => {
    assert.strictEqual(row(12).entrees, '-')
    assert.strictEqual(row(12).originalEntrees, 100)
    assert.strictEqual(row(12).stock, '-')
    assert.strictEqual(row(12).originalStock, 50)
    assert.deepEqual(
      sum.map((item) => item.idReferentiel),
      [1, 11, 12, 13, 14],
    )
  })

  it('prend le stock du dernier mois et planche le total parent à 0', () => {
    const parent = {
      id: 2,
      label: 'JAF',
      code_import: '2',
      childrens: [
        { id: 21, compter: true, label: 'A', code_import: '2.1' },
        { id: 22, compter: true, label: 'B', code_import: '2.2' },
      ],
    }
    const rows = _buildSumTab(
      [
        activity(21, JAN, { entrees: -4, originalEntrees: -4, sorties: 1, originalSorties: 1, stock: 3, originalStock: 3 }),
        activity(21, FEB, { entrees: 1, originalEntrees: 1, sorties: -2, originalSorties: -2, stock: -5, originalStock: -5 }),
        activity(22, JAN, { entrees: 1, originalEntrees: 1, stock: 2, originalStock: 2 }),
      ],
      [parent, ...parent.childrens],
    )

    const total = rows.find((item) => item.idReferentiel === 2)
    const child = rows.find((item) => item.idReferentiel === 21)

    assert.strictEqual(total.entrees, 1)
    assert.strictEqual(total.sorties, 1)
    assert.strictEqual(total.stock, 0)
    assert.strictEqual(total.originalStock, 0)
    assert.strictEqual(child.entrees, -3)
    assert.strictEqual(child.stock, -5)
  })

  it('garde un contentieux visible sans aucune activité sur la période', () => {
    const orphan = { id: 99, label: 'Suivi sous écrou', code_import: '100.9.2.13.' }
    const sum = _buildSumTab([], [orphan])
    const row = sum.find((item) => item.idReferentiel === 99)

    assert.strictEqual(row.entrees, '-')
    assert.strictEqual(row.originalEntrees, '-')
    assert.strictEqual(row.sorties, '-')
    assert.strictEqual(row.stock, '-')
    assert.strictEqual(row.contentieux.label, 'Suivi sous écrou')
    assert.strictEqual(row.contentieux.code_import, '100.9.2.13.')
  })

  it('met un tiret lorsqu il n y a aucune valeur', () => {
    const [empty] = _buildSumTab([activity(11, JAN)], [social.childrens[0]])

    assert.strictEqual(empty.entrees, '-')
    assert.strictEqual(empty.originalEntrees, '-')
    assert.strictEqual(empty.sorties, '-')
    assert.strictEqual(empty.stock, '-')
    assert.strictEqual(empty.originalStock, '-')
  })
})
