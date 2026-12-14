import { assert } from 'chai'
import {
  containsMatricule,
  contentieuxAvailableOnBackup,
  detectDelimiter,
  isOpenEnded,
  isTprCodejur,
  isZeroEtpT,
  matchFonction,
  matchTprx,
  parseEtp,
  parseFrenchDate,
  pickAgent,
  readEffectifFile,
  resolveDuplicateMatricules,
  resolveLolfi,
  tprBelongsToArrondissement,
  tprxSearchLabels,
} from '../../src/prod-decembre-2026/import-effectifs'

describe('import effectifs TPR décembre 2026', () => {
  it('ne garde que les codejur qui commencent par TPR', () => {
    assert.isTrue(isTprCodejur('TPR MEAUX'))
    assert.isTrue(isTprCodejur(' tprx meaux '))
    assert.isFalse(isTprCodejur('AC PARIS'))
    assert.isFalse(isTprCodejur('TJ PARIS'))
  })

  it('transforme TPR en TPRX et applique les exceptions de libellé', () => {
    assert.deepEqual(tprxSearchLabels('TPR MEAUX'), ['TPRX MEAUX'])
    const labels = tprxSearchLabels('TPR SAINT GERMAIN EN LAYE')
    assert.include(labels, 'TPRX SAINT GERMAIN EN LAYE')
    assert.include(labels, 'TPRX SAINT-GERMAIN-EN-LAYE')
    assert.include(tprxSearchLabels('TPR VIRE'), 'TPRX VIRE NORMANDIE')
    assert.include(tprxSearchLabels('TPR SAINT-DIE'), 'TPRX SAINT DIE DES VOSGES')
    assert.include(tprxSearchLabels('TPR OLORON SAINTE MARIE'), 'TPRX OLORON STE MARIE')
  })

  it('retrouve le TPRX par son libellé normalisé', () => {
    const list = [
      { id: 1, label: 'TPRX SAINT-GERMAIN-EN-LAYE', backup_id: 9 },
      { id: 2, label: 'TJ PARIS', backup_id: 3 },
    ]
    const found = matchTprx(list, 'TPR SAINT GERMAIN EN LAYE')
    assert.equal(found.tprx.id, 1)
    assert.isNull(matchTprx(list, 'TPR INCONNU').tprx)
  })

  it('cherche le matricule en contenant, y compris collé au prénom', () => {
    assert.isTrue(containsMatricule('136837MADELEINE', '136837'))
    assert.isTrue(containsMatricule('136837ALIBERTMADELEINE', '136837'))
    assert.isFalse(containsMatricule('1368371MADELEINE', '136837'))
    assert.isFalse(containsMatricule('99136837', '136837'))
  })

  it('préfère l’agent dont le matricule contient aussi le prénom et signale les égalités', () => {
    const madeleine = { id: 1, matricule: '136837MADELEINE', first_name: 'MADELEINE', last_name: 'ALIBERT' }
    const other = { id: 2, matricule: '136837', first_name: 'PAUL', last_name: 'AUTRE' }
    const picked = pickAgent([other, madeleine], { matricule: '136837', prenom: 'MADELEINE', nom: 'ALIBERT' })
    assert.equal(picked.agent.id, 1)

    const ambiguous = pickAgent(
      [
        { id: 3, matricule: '136837MADELEINE', first_name: 'MADELEINE', last_name: 'ALIBERT' },
        { id: 4, matricule: '136837MADELEINE', first_name: 'MADELEINE', last_name: 'ALIBERT' },
      ],
      { matricule: '136837', prenom: 'MADELEINE', nom: 'ALIBERT' },
    )
    assert.isNull(ambiguous.agent)
    assert.lengthOf(ambiguous.ambiguous, 2)
  })

  it('lit les dates françaises et ignore la fin ouverte 2999', () => {
    const arrival = parseFrenchDate('01.08.2021 00:00:00')
    assert.equal(arrival.getFullYear(), 2021)
    assert.equal(arrival.getMonth(), 7)
    assert.equal(arrival.getDate(), 1)
    assert.equal(parseFrenchDate('01/12/2025').getMonth(), 11)
    assert.isNull(parseFrenchDate(''))
    assert.isNull(parseFrenchDate('32/01/2021'))
    assert.isTrue(isOpenEnded(parseFrenchDate('01.01.2999 00:00:00')))
    assert.isFalse(isOpenEnded(parseFrenchDate('01.09.2026')))
  })

  it('prend etp_t, puis la posad si etp_t est vide', () => {
    assert.deepEqual(parseEtp('1', 'DLD'), { etp: 1, source: 'etp_t' })
    assert.deepEqual(parseEtp('0', 'PT'), { etp: 0, source: 'etp_t' })
    assert.deepEqual(parseEtp('', 'PT'), { etp: 1, source: 'posad' })
    assert.deepEqual(parseEtp('', 'DLD'), { etp: 0, source: 'posad' })
    assert.deepEqual(parseEtp('1,5', ''), { etp: 1.5, source: 'etp_t' })
  })

  it('autorise un contentieux sans restriction et refuse un contentieux réservé ailleurs', () => {
    assert.isTrue(contentieuxAvailableOnBackup(null, 4))
    assert.isTrue(contentieuxAvailableOnBackup([4, 8], 4))
    assert.isFalse(contentieuxAvailableOnBackup([8], 4))
    assert.isFalse(contentieuxAvailableOnBackup([], 4))
  })

  it('retrouve la fonction dans la catégorie issue de la LOLFI', () => {
    const fonctions = [
      { id: 1, code: 'B', label: 'B GREFFIER', category_id: 2 },
      { id: 2, code: 'B', label: 'Autre', category_id: 9 },
      { id: 4, code: 'A GREFFIER', label: 'A GREFFIER', category_id: 2 },
      { id: 5, code: 'DSGJ', label: 'DSGJ', category_id: 2 },
      { id: 6, code: 'CB', label: 'CB', category_id: 2 },
      { id: 7, code: 'CT', label: 'CT', category_id: 2 },
      { id: 8, code: 'SA', label: 'SA', category_id: 2 },
      { id: 9, code: 'Contractuel B', label: 'Contractuel B', category_id: 2 },
    ]
    assert.equal(matchFonction(fonctions, 'B GREFFIER', 2).id, 1)
    assert.equal(matchFonction(fonctions, 'A greffier', 2).id, 4)
    assert.isNull(matchFonction(fonctions, '_NR', 2))
    assert.isNull(matchFonction(fonctions, '', 2))
    const juges = [
      { id: 10, code: 'J', label: 'Juge', category_id: 3 },
      { id: 11, code: 'J', label: 'Autre', category_id: 9 },
    ]
    assert.equal(matchFonction(juges, 'JLF', 3).id, 10)
    assert.equal(matchFonction(juges, 'Juge du livre foncier', 3).id, 10)
    const vicePresidents = [
      { id: 20, code: 'VPCP', label: 'Vice-Président chargé des fonctions de juge des contentieux de la protection', category_id: 3 },
      { id: 21, code: 'VPCP', label: 'Autre', category_id: 3 },
      { id: 22, code: 'VPCP', label: 'Vice-Président chargé des fonctions de juge des contentieux de la protection', category_id: 9 },
    ]
    assert.equal(matchFonction(vicePresidents, 'VPCP', 3).id, 20)
    assert.equal(matchFonction(fonctions, 'Greffier (Tous grades) (117)', 2).id, 1)
    assert.equal(matchFonction(fonctions, 'Secrétaire administratif justice de proximité (2)', 2).id, 8)
    assert.equal(
      matchFonction(
        [{ id: 30, code: 'CONT C JP', label: 'CONTRACTUEL C JUSTICE DE PROXIMITE', category_id: 2 }],
        'Contractuel C Justice de Proximite (10)',
        2,
      ).id,
      30,
    )
    assert.isTrue(isZeroEtpT('0'))
    assert.isTrue(isZeroEtpT('0,0'))
    assert.isFalse(isZeroEtpT(''))
    assert.isFalse(isZeroEtpT('1'))
  })

  it('déduit la catégorie et la fonction depuis la LOLFI, la colonne N prévaut', () => {
    assert.deepEqual(resolveLolfi('Greffier', ''), {
      categoryLabel: 'Greffe',
      fonctionSource: 'B GREFFIER',
      fonctionFrom: 'LOLFI',
      known: true,
    })
    assert.deepEqual(resolveLolfi('Cadre greffier', ''), {
      categoryLabel: 'Greffe',
      fonctionSource: 'A GREFFIER',
      fonctionFrom: 'LOLFI',
      known: true,
    })
    assert.equal(resolveLolfi('Adjoint administratif', '').fonctionSource, 'CB')
    assert.equal(resolveLolfi('Adjoint technique', '').fonctionSource, 'CT')
    assert.equal(resolveLolfi('Contractuel B', '').fonctionSource, 'Contractuel B')
    assert.equal(resolveLolfi('Directeur', '').fonctionSource, 'DSGJ')
    assert.equal(resolveLolfi('Directeur principal', '').fonctionSource, 'DSGJ')
    assert.equal(resolveLolfi('Secrétaire administratif', '').fonctionSource, 'SA')
    assert.equal(resolveLolfi('Greffier (Tous grades) (117)', '').fonctionSource, 'B GREFFIER')
    assert.equal(resolveLolfi('Secrétaire administratif justice de proximité (2)', '').fonctionSource, 'SA')
    assert.equal(resolveLolfi('Contractuel C Justice de Proximite (10)', '').fonctionSource, 'CONT C JP')
    assert.equal(resolveLolfi('Contractuel C Justice de Proximite (10)', '').categoryLabel, 'Greffe')
    assert.deepEqual(resolveLolfi('1er grade', ''), {
      categoryLabel: 'Magistrat',
      fonctionSource: '1er grade',
      fonctionFrom: 'colonne L',
      known: true,
    })
    assert.equal(resolveLolfi('2ème grade', '').categoryLabel, 'Magistrat')
    assert.equal(resolveLolfi('3ème grade supérieur', '').categoryLabel, 'Magistrat')
    const overridden = resolveLolfi('Greffier', 'JLF')
    assert.equal(overridden.categoryLabel, 'Greffe')
    assert.equal(overridden.fonctionSource, 'JLF')
    assert.equal(overridden.fonctionFrom, 'colonne N')
    assert.equal(resolveLolfi('1er grade', 'J').fonctionSource, 'J')
    assert.isFalse(resolveLolfi('Inconnu', '').known)
    assert.equal(resolveLolfi('Inconnu', '_NR').fonctionSource, '')
  })

  it('signale un TPR hors de l’arrondissement de la fiche', () => {
    const meaux = { id: 5, parent_id: null }
    const tprMeaux = { id: 12, parent_id: 5 }
    const tprVire = { id: 18, parent_id: 9 }
    const sibling = { id: 13, parent_id: 5 }
    assert.isTrue(tprBelongsToArrondissement(meaux, tprMeaux))
    assert.isTrue(tprBelongsToArrondissement(sibling, tprMeaux))
    assert.isTrue(tprBelongsToArrondissement(tprMeaux, tprMeaux))
    assert.isFalse(tprBelongsToArrondissement(meaux, tprVire))
    assert.isFalse(tprBelongsToArrondissement(meaux, { id: 20, parent_id: null }))
    assert.isFalse(tprBelongsToArrondissement(null, tprMeaux))
  })

  it('ne garde qu’une fiche avec situation quand le matricule est en double', () => {
    const without = { id: 1, matricule: '100' }
    const first = { id: 2, matricule: '100' }
    const second = { id: 3, matricule: '100' }

    const chosen = resolveDuplicateMatricules([without, first, second], [2])
    assert.equal(chosen.agent.id, 2)
    assert.lengthOf(chosen.ambiguous, 0)
    assert.equal(chosen.ignoredWithoutSituation, 2)

    const blocked = resolveDuplicateMatricules([first, second], [2, 3])
    assert.isNull(blocked.agent)
    assert.lengthOf(blocked.ambiguous, 2)

    const none = resolveDuplicateMatricules([without, { id: 4 }], [])
    assert.isNull(none.agent)
    assert.lengthOf(none.ambiguous, 0)
  })

  it('filtre le fichier sur les agents TPR', async () => {
    const csv = [
      'hmatricule;nom;prenom;codejur;debut;fin;fonction;posad;etp_t',
      '162029;ABID;JAMILA;AC PARIS;01.08.2021;01.01.2999;_NR;DLD;0',
      '136837;ALIBERT;MADELEINE;TPR MEAUX;01.12.2025;01.09.2026;B;PT;1',
      '100;MARTIN;PAUL;TPRX MELUN;01/01/2024;01.01.2999;SA;PT;0,8',
    ].join('\n')

    assert.equal(detectDelimiter(csv), ';')
    const parsed = await readEffectifFile(csv)
    assert.equal(parsed.totalRows, 3)
    assert.equal(parsed.ignored, 1)
    assert.deepEqual(
      parsed.agents.map((agent) => agent.hmatricule),
      ['136837', '100'],
    )
    assert.equal(parsed.agents[0].codejur, 'TPR MEAUX')
    assert.equal(parsed.agents[0].line, 3)
    assert.equal(parsed.agents[1].etpT, '0,8')
  })

  it('lit l’info LOLFI en colonne L et la fonction en colonne N', async () => {
    const header = Array.from({ length: 16 }, () => '')
    header[1] = 'hmatricule'
    header[7] = 'codejur'
    header[15] = 'etp_t'
    const row = Array.from({ length: 16 }, () => '')
    row[1] = '555'
    row[7] = 'TPR VIRE'
    row[11] = 'Greffier'
    row[13] = 'JLF'
    row[15] = '1'
    const parsed = await readEffectifFile([header.join(';'), row.join(';')].join('\n'))
    assert.equal(parsed.agents[0].lolfi, 'Greffier')
    assert.equal(parsed.agents[0].fonction, 'JLF')
    assert.equal(parsed.agents[0].etpT, '1')
  })
})
