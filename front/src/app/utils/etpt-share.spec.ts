import { contentieuxChildToParent, etptScale, EtptActivity } from './etpt-share'

const MARTIGUES = 2
const PROVENCE = 3
const SOCIAL = 200
const AUTRES = 300
const SOUTIEN = 301

const childToParent = contentieuxChildToParent([{ id: AUTRES, childrens: [{ id: SOUTIEN }] }, { id: SOCIAL }, { id: 100 }])

const activity = (contentieuxId: number, percent: number, backupId: number): EtptActivity => ({
  percent,
  contentieux: { id: contentieuxId },
  backupId,
})

describe("Part d'ETPT sur une juridiction", () => {
  it('partage 1 ETPT ventilé à 50 % sur deux juridictions', () => {
    const activities = [activity(100, 50, MARTIGUES), activity(SOCIAL, 50, PROVENCE)]

    expect(etptScale(activities, MARTIGUES, PROVENCE, childToParent)).toBeCloseTo(0.5, 9)
    expect(etptScale(activities, PROVENCE, PROVENCE, childToParent)).toBeCloseTo(0.5, 9)
  })

  it('ne compte pas le sous-contentieux déjà porté par son parent', () => {
    const activities = [activity(100, 40, MARTIGUES), activity(SOCIAL, 50, PROVENCE), activity(AUTRES, 10, PROVENCE), activity(SOUTIEN, 10, PROVENCE)]

    expect(etptScale(activities, MARTIGUES, PROVENCE, childToParent)).toBeCloseTo(0.4, 9)
    expect(etptScale(activities, PROVENCE, PROVENCE, childToParent)).toBeCloseTo(0.6, 9)
  })

  it("garde l'ETPT entier quand l'agent n'est ventilé que sur un lieu", () => {
    const activities = [activity(100, 80, MARTIGUES)]

    expect(etptScale(activities, MARTIGUES, MARTIGUES, childToParent)).toBe(1)
    expect(etptScale(activities, PROVENCE, MARTIGUES, childToParent)).toBe(0)
  })

  it("garde l'ETPT entier sur le lieu d'accueil sans ventilation, et 0 ailleurs", () => {
    expect(etptScale([], MARTIGUES, MARTIGUES, childToParent)).toBe(1)
    expect(etptScale([], PROVENCE, MARTIGUES, childToParent)).toBe(0)
  })
})
