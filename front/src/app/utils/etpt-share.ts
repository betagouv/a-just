/**
 * Activité utilisée pour la part d'ETPT d'un agent sur une juridiction.
 */
export interface EtptActivity {
  percent?: number | null
  backupId?: number | null
  backup?: { id?: number | null } | null
  contentieux?: { id?: number | null } | null
  referentielId?: number | null
}

/**
 * Enfant de contentieux → id de son parent de tête.
 * La saisie enregistre les deux : le total (parent) et chaque ligne (enfant).
 */
export function contentieuxChildToParent(referentiels: { id?: number; childrens?: { id?: number }[] }[] | null | undefined): Map<number, number> {
  const map = new Map<number, number>()
  for (const node of referentiels || []) {
    const parentId = Number(node?.id)
    if (!parentId) continue
    for (const child of node.childrens || []) {
      const childId = Number(child?.id)
      if (childId) map.set(childId, parentId)
    }
  }
  return map
}

const activityBackupId = (activity: EtptActivity, home: number): number => {
  const id = activity?.backupId ?? activity?.backup?.id
  if (id == null || id === ('' as unknown as number)) return home
  return Number(id)
}

const activityContentieuxId = (activity: EtptActivity): number | null => {
  const id = activity?.contentieux?.id ?? activity?.referentielId
  if (id == null || id === ('' as unknown as number)) return null
  return Number(id)
}

/**
 * Part de l'ETPT d'un agent pour une juridiction.
 *
 * Sur l'arrondissement, l'appelant garde l'ETPT entier.
 * Sur une juridiction :
 * - ventilé sur un seul lieu : l'ETPT reste entier sur ce lieu, 0 ailleurs ;
 * - ventilé sur plusieurs lieux : part = somme locale / somme de tous les lieux
 *   (1 ETPT, 50 % Martigues et 50 % Provence → 0,5 et 0,5) ;
 * - sans ventilation : l'ETPT reste entier sur le lieu d'accueil, 0 ailleurs.
 *
 * Un sous-contentieux dont le parent est déjà ventilé sur le même lieu
 * n'entre pas dans la somme : son temps est déjà dans le pourcentage du parent.
 */
export function etptScale(
  activities: EtptActivity[] | null | undefined,
  backupId: number,
  homeBackupId: number | null | undefined,
  childToParent: Map<number, number> = new Map(),
): number {
  const selected = Number(backupId)
  const home = Number(homeBackupId)
  const contentieuxByBackup = new Map<number, Set<number>>()

  for (const activity of activities || []) {
    if (!Number(activity.percent)) continue
    const id = activityBackupId(activity, home)
    const contentieuxId = activityContentieuxId(activity)
    if (!contentieuxByBackup.has(id)) contentieuxByBackup.set(id, new Set())
    if (contentieuxId) contentieuxByBackup.get(id)!.add(contentieuxId)
  }

  const byBackup = new Map<number, number>()
  for (const activity of activities || []) {
    const id = activityBackupId(activity, home)
    const contentieuxId = activityContentieuxId(activity)
    const parentId = contentieuxId ? childToParent.get(contentieuxId) : null
    if (parentId && contentieuxByBackup.get(id)?.has(parentId)) continue
    byBackup.set(id, (byBackup.get(id) || 0) + (Number(activity.percent) || 0))
  }

  const localSum = byBackup.get(selected) || 0
  if (byBackup.size <= 1) {
    if (byBackup.size === 0) return Number.isFinite(home) && home === selected ? 1 : Number.isFinite(home) ? 0 : 1
    return byBackup.has(selected) ? 1 : 0
  }

  const total = [...byBackup.values()].reduce((sum, value) => sum + value, 0)
  return total ? localSum / total : 0
}
