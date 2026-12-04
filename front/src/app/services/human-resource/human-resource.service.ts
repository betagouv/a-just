import { computed, effect, inject, Injectable, signal, WritableSignal } from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { isNaN, maxBy, minBy, orderBy, sumBy } from 'lodash'
import { BehaviorSubject } from 'rxjs'
import { ActivitiesService } from '../activities/activities.service'
import { ServerService } from '../http-server/server.service'
import { ContentieuReferentielInterface } from '../../interfaces/contentieu-referentiel'
import { BackupInterface } from '../../interfaces/backup'
import { HRCategoryInterface } from '../../interfaces/hr-category'
import { HRFonctionInterface } from '../../interfaces/hr-fonction'
import { importedSituation } from '../../routes/human-resource/add-ventilation/add-ventilation.component'
import { HumanResourceInterface } from '../../interfaces/human-resource-interface'
import { RHActivityInterface } from '../../interfaces/rh-activity'
import { getShortMonthString, today } from '../../utils/dates'
import { contentieuxChildToParent, etptScale } from '../../utils/etpt-share'
import { HRSituationInterface } from '../../interfaces/hr-situation'
import { JuridictionGroupInterface } from '../../interfaces/juridictions.interface'

/**
 * Service de récupération des fiches +
 */

@Injectable({
  providedIn: 'root',
})
export class HumanResourceService {
  serverService = inject(ServerService)
  activitiesService = inject(ActivitiesService)
  /**
   * Liste des contentieux sans soutien et indispo
   */
  mainContentieuxReferentiel = signal<ContentieuReferentielInterface[]>([])
  /**
   * Liste des contentieux uniquement filtré
   */
  mainContentieuxReferentielFiltered = signal<ContentieuReferentielInterface[]>([])
  /**
   * Liste des contentieux + soutien + indispo
   */
  contentieuxReferentiel: BehaviorSubject<ContentieuReferentielInterface[]> = new BehaviorSubject<ContentieuReferentielInterface[]>([])
  /**
   * Liste des contentieux uniquement
   */
  contentieuxReferentielOnly: BehaviorSubject<ContentieuReferentielInterface[]> = new BehaviorSubject<ContentieuReferentielInterface[]>([])
  /**
   * Liste des contentieux uniquement filtré
   */
  contentieuxReferentielOnlyFiltered: BehaviorSubject<ContentieuReferentielInterface[]> = new BehaviorSubject<ContentieuReferentielInterface[]>([])
  /**
   * Référentiel de l'arrondissement. Sans arrondissement, c'est celui du backup.
   * Les pastilles de ventilation s'en servent : il contient les contentieux
   * réservés aux autres juridictions du groupe.
   */
  contentieuxReferentielArrondissement: BehaviorSubject<ContentieuReferentielInterface[]> = new BehaviorSubject<ContentieuReferentielInterface[]>([])
  /**
   * Liste des juridictions dont à accès l'utilisateur
   */
  backups: BehaviorSubject<BackupInterface[]> = new BehaviorSubject<BackupInterface[]>([])
  /**
   * Converti en signal la variable backups qui est une observable
   */
  backupsS = toSignal(this.backups, { initialValue: [] })
  /**
   * Id de la juridiction selectionnée
   */
  backupId: BehaviorSubject<number | null> = new BehaviorSubject<number | null>(null)
  /**
   * Converti en signal la variable backupId qui est une observable
   */
  backupIdS = toSignal(this.backupId, { initialValue: null })
  /**
   * Juridiction selectionnée
   */
  hrBackup: BehaviorSubject<BackupInterface | null> = new BehaviorSubject<BackupInterface | null>(null)
  /**
   * Converti en signal la variable hrBackup qui est une observable
   */
  hrBackupS = toSignal(this.hrBackup, { initialValue: null })
  /**
   * Liste des groupes de juridictions dont à accès l'utilisateur
   */
  juridictionGroups = signal<JuridictionGroupInterface[]>([])
  /**
   * Juridiction group selected
   */
  juridictionGroupSelected = computed<JuridictionGroupInterface | null>(() => {
    const backupId = this.backupIdS()
    if (backupId === null || backupId === undefined) {
      return null
    }

    if (backupId > 0) {
      return this.juridictionGroups().find((g) => g.backups?.some((b) => b.id === backupId)) || null
    }

    return this.juridictionGroups().find((g) => g.id === backupId * -1) || null
  })
  /**
   * Droit d'édition: une juridiction précise (id positif) est toujours éditable,
   * un arrondissement (id négatif) seulement avec un accès complet au groupe.
   */
  canEditSelectedJuridiction = computed(() => {
    const currentArr = this.juridictionGroupSelected()
    if (currentArr) {
      return currentArr.fullAccess === true
    } else {
      return true
    }
  })
  /**
   * Juridictions portées par une fiche : rattachement et ventilations.
   */
  agentBackupIds(hr: HumanResourceInterface | null | undefined): number[] {
    const ids = new Set<number>()
    if (!hr) return []

    if (hr.backupId) ids.add(hr.backupId)
    for (const situation of hr.situations || []) {
      for (const activity of situation.activities || []) {
        const id = activity.backup?.id ?? activity.backupId
        if (id) ids.add(id)
      }
    }

    return [...ids]
  }
  /**
   * Sur une juridiction, la ventilation de cette juridiction est modifiable
   * même si l'agent est aussi affecté ailleurs. La vue arrondissement reste
   * réservée à l'accès complet du groupe.
   */
  canEditAgent(_hr: HumanResourceInterface | null | undefined): boolean {
    const backupId = this.backupIdS() ?? 0
    if (backupId <= 0 || this.canEditSelectedJuridiction()) {
      return this.canEditSelectedJuridiction()
    }

    return true
  }
  /**
   * Suppression de la fiche ou d'une situation : toutes les juridictions de l'agent
   * doivent être accessibles, sinon la part ventilée ailleurs serait effacée.
   */
  canFullyEditAgent(hr: HumanResourceInterface | null | undefined): boolean {
    if (!this.canEditAgent(hr)) return false

    const accessible = new Set(this.backupsS().map((backup) => backup.id))
    return this.agentBackupIds(hr).every((id) => accessible.has(id))
  }
  /**
   * Sans accès complet au groupe, la ventilation ne se modifie que sur la juridiction affichée.
   */
  ventilationLockedToCurrentBackup(): boolean {
    const backupId = this.backupIdS() ?? 0
    return backupId > 0 && !this.canEditSelectedJuridiction()
  }
  /**
   * Vérifie si la juridiction est une juridiction et non un arrondissement
   */
  isBackup = computed(() => {
    const backupId = this.backupIdS() ?? 0
    return backupId > 0
  })
  /**
   * Vérifie si la juridiction est un arrondissement
   */
  isArrondissement = computed(() => {
    const backupId = this.backupIdS() ?? 0
    return backupId < 0
  })
  /**
   * Liste des juridictions de l'utilisateur qui n'appartiennent à aucun groupe
   */
  backupsWithoutGroup = signal<BackupInterface[]>([])
  /**
   * Liste des catégories
   */
  categories: BehaviorSubject<HRCategoryInterface[]> = new BehaviorSubject<HRCategoryInterface[]>([])
  /**
   * Liste des fonctions
   */
  fonctions: BehaviorSubject<HRFonctionInterface[]> = new BehaviorSubject<HRFonctionInterface[]>([])
  /**
   * Liste des id que l'on peut affiche
   */
  componentIdsCanBeView: BehaviorSubject<number[]> = new BehaviorSubject<number[]>([])
  /**
   * Referentiel avec les activités importés sous excels
   */
  importedSituation: BehaviorSubject<importedSituation | null> = new BehaviorSubject<importedSituation | null>(null)
  /**
   * temp ids to can view
   */
  tmpComponentIdsCanBeView: number[] = []
  /**
   * Interface to catcher  can be view
   */
  interfaceWatcherTmp: any = null
  /**
   * Liste du référentiels des indispos
   */
  allIndisponibilityReferentiel: ContentieuReferentielInterface[] = []
  /**
   * Liste des id du référentiels des indispos
   */
  allIndisponibilityReferentielIds: Array<number> = []
  /**
   * Liste des catégories sélectionnée dans l'écran du ventilateur en cache
   */
  categoriesFilterListIds: number[] = []
  /**
   * Liste des référentiels sélectionnée dans l'écran du ventilateur en cache
   */
  selectedReferentielIds: number[] = []
  /**
   * Liste des sous référentiels sélectionnée dans l'écran du ventilateur en cache
   */
  selectedSubReferentielIds: number[] | null = null
  /**
   * Last backup Id
   */
  lastBackupId: number | null = null
  /**
   * Group ou juridiction selected => Workspace selected
   */
  workspaceSelected = computed(() => {
    const backupId = this.backupIdS()
    if (backupId === null || backupId === undefined || backupId === 0) {
      return null
    }

    if (backupId > 0) {
      return this.hrBackupS() || null
    }

    return this.juridictionGroupSelected() || null
  })
  /**
   * Vérifie si la juridiction est une juridiction de TPRX, Attention c'est une valeur basé sur le label
   */
  isTPRX = computed(() => {
    const backupLabel = this.hrBackupS()?.label
    if (!backupLabel) {
      return false
    }
    // Les labels TPRX sont de la forme « TPRX SALON DE PROVENCE », pas seulement « TPRX ».
    return /^(TPX|TPRX)(\s|$)/.test(backupLabel.trim().toUpperCase())
  })
  /**
   * Liste des alertes
   */
  alertList: WritableSignal<string[]> = signal([])
  /**
   * backupId lu dans le localStorage, appliqué seulement une fois la liste
   * des juridictions autorisées connue.
   */
  private pendingBackupId: number | null = null
  /**
   *
   */
  addVentilationDisplayImportLabels = signal<boolean>(false)

  /**
   * Constructeur qui lance le chargement d'une juridiction au chargement de la page
   */
  constructor() {
    const storedBackupId = localStorage.getItem('backupId')
    if (storedBackupId != null && storedBackupId !== '') {
      const id = Number(storedBackupId)
      // 0 n'est ni une juridiction ni un arrondissement : la valeur sera écartée
      // dès que la liste autorisée est connue.
      this.pendingBackupId = Number.isFinite(id) ? id : 0
    }

    effect(() => {
      const backups = this.backupsS()
      if (!backups || backups.length === 0) {
        return
      }

      const current = this.backupIdS()
      const candidate = current ?? this.pendingBackupId
      if (candidate == null) {
        const fallbackId = backups[0].id
        if (current !== fallbackId) {
          this.backupId.next(fallbackId)
        }
        return
      }

      // les groupes sont posés avant `backups` dans initDatas : on peut
      // résoudre un id négatif (arrondissement) dès que les juridictions arrivent.
      if (!this.isWorkspaceAllowed(candidate, backups)) {
        this.pendingBackupId = null
        localStorage.removeItem('backupId')
        const fallbackId = backups[0].id
        if (current !== fallbackId) {
          this.backupId.next(fallbackId)
        }
        return
      }

      if (current !== candidate) {
        this.pendingBackupId = null
        this.backupId.next(candidate)
        return
      }

      this.pendingBackupId = null
      this.onSelectBackupOrGroup(candidate)
    })

    effect(() => {
      const backupId = this.backupIdS()
      if (backupId !== null) {
        this.activitiesService.hrBackupId = backupId || null
        localStorage.setItem('backupId', '' + backupId)
      }
    })
  }

  /**
   * Pour transformer les dates en vrais objets date
   * @param h
   * @returns
   */
  formatHR(h: HumanResourceInterface) {
    return {
      ...h,
      dateStart: h.dateStart ? new Date(h.dateStart) : undefined,
      dateEnd: h.dateEnd ? new Date(h.dateEnd) : undefined,
      updatedAt: new Date(h.updatedAt),
    }
  }

  private track(path: string, payload: object) {
    return this.serverService.post(path, payload)
  }

  trackVentilationView(backupId: number) {
    return this.track('human-resources/log-ventilation-view', { backupId })
  }

  trackHumanResourceView(hrId: number) {
    return this.track('human-resources/log-human-resource-view', { hrId })
  }

  trackVentilationDateChange(backupId: number, date: Date | string) {
    return this.track('human-resources/log-ventilation-date-change', { backupId, date })
  }

  trackVentilationCategoryChange(backupId: number, categoryId: number, selected: boolean) {
    return this.track('human-resources/log-ventilation-category-change', { backupId, categoryId, selected })
  }

  trackVentilationOptionsChange(
    backupId: number,
    payload: {
      sort?: any
      order?: any
      display?: any
      filterValues?: any
      filterIndispoValues?: any
      referentielIds?: any
      subReferentielIds?: any
    },
  ) {
    return this.serverService.post('human-resources/log-ventilation-options-change', { backupId, ...payload })
  }
  /**
   * Création d'une fiche vide
   * @returns
   */
  async createHumanResource() {
    const activities: RHActivityInterface[] = []

    const hr = {
      id: -1,
      firstName: null,
      lastName: null,
      activities,
      situations: [],
      indisponibilities: [],
      updatedAt: new Date(),
    }

    const newHR = await this.updateRemoteHR(hr)
    return newHR.id
  }

  /**
   * Suppression d'un jeu de donnée d'une juridiction
   * @returns
   */
  async removeBackup() {
    if (confirm('Êtes-vous sûr de vouloir supprimer cette sauvegarde?')) {
      return this.serverService.delete(`human-resources/remove-backup/${this.backupId.getValue()}`).then(() => {
        this.backupId.next(null)
      })
    }

    return Promise.resolve()
  }

  /**
   * Dupplication d'une juridiction
   * @returns
   */
  duplicateBackup() {
    const backup = this.backups.getValue().find((b) => b.id === this.backupId.getValue())

    const backupName = prompt('Sous quel nom ?', `${backup?.label} - copie`)
    if (backupName) {
      return this.serverService
        .post(`human-resources/duplicate-backup`, {
          backupId: this.backupId.getValue(),
          backupName,
        })
        .then((r) => {
          this.backupId.next(r.data)
        })
    }

    return Promise.resolve()
  }

  /**
   * Suppression d'une fiche d'une juridiction
   * @param id
   * @param skipConfirm
   * @returns
   */
  async removeHrById(id: number, skipConfirm = false) {
    if (skipConfirm || confirm('Supprimer cette personne ?')) {
      return this.serverService.delete(`human-resources/remove-hr/${id}`).then(() => {
        // update date of backup after remove
        const hrBackups = this.backups.getValue()
        const backupIndex = hrBackups.findIndex((b) => b.id === this.backupId.getValue())
        if (backupIndex !== -1) {
          hrBackups[backupIndex].date = new Date()
          this.backups.next(hrBackups)
        }
        return true
      })
    }

    return false
  }

  /**
   * Annule une duplication : supprime les situations copiées puis la fiche
   * @param hr
   * @returns
   */
  async cancelDuplicatedAgent(hr: HumanResourceInterface) {
    let currentHr: HumanResourceInterface | null = hr
    let safety = (hr.situations?.length || 0) + 5

    while (currentHr?.situations?.length && safety > 0) {
      safety--
      const previousCount = currentHr.situations.length
      const situationId = currentHr.situations[0].id
      const updatedHr = await this.removeSituation(situationId, false)

      if (!updatedHr || updatedHr.situations.length >= previousCount) {
        return false
      }

      currentHr = updatedHr
    }

    if (currentHr?.situations?.length) {
      return false
    }

    return this.removeHrById(hr.id, true)
  }

  /**
   * Création d'une juridiction vide
   * @returns
   */
  createEmpyHR() {
    let backupName = prompt('Sous quel nom ?')

    if (backupName) {
      return this.serverService
        .post(`human-resources/save-backup`, {
          hrList: [],
          backupName: backupName,
        })
        .then((r) => {
          this.backupId.next(r.data)
        })
    }

    return Promise.resolve()
  }

  /**
   * Filtre d'une situation d'une fiche à une date précise
   * @param hr
   * @param date
   * @param order
   * @returns
   */
  findSituation(hr: HumanResourceInterface | null, date?: Date, order = 'desc'): any {
    if (date) {
      date = today(date)
    }

    if (hr?.dateEnd && date) {
      // control de date when the person goone
      const dateEnd = today(hr.dateEnd)
      if (dateEnd.getTime() < date.getTime()) {
        return {
          id: 0,
          etp: 0,
          category: null,
          fonction: null,
          dateStart: dateEnd,
          activities: [],
        }
      }
    }
    let situations = this.findAllSituations(hr, date, order)
    return situations.length ? situations[0] : null
  }

  /**
   * Liste de toutes les situations jusqu'à une date saisie
   * @param hr
   * @param date
   * @param order
   * @param inFuture
   * @returns
   */
  findAllSituations(hr: HumanResourceInterface | null, date?: Date, order: string | boolean = 'desc', inFuture: boolean = false) {
    let situations = orderBy(
      hr?.situations || [],
      [
        function (o: HRSituationInterface) {
          const date = new Date(o.dateStart)
          return date.getTime()
        },
      ],
      // @ts-ignore
      [order],
    )

    if (date) {
      situations = situations.filter((hra) => {
        const dateStart = today(hra.dateStart)
        if (!inFuture) {
          return dateStart.getTime() <= date.getTime()
        } else {
          return dateStart.getTime() > date.getTime()
        }
      })
    }

    return situations
  }

  /**
   * Filtre des indispos d'une fiche
   * @param hr
   * @param date
   * @returns
   */
  findAllIndisponibilities(hr: HumanResourceInterface | null, date?: Date) {
    let indisponibilities = orderBy(
      hr?.indisponibilities || [],
      [
        function (o: RHActivityInterface) {
          const date = o.dateStart ? new Date(o.dateStart) : new Date()
          return date.getTime()
        },
      ],
      ['desc'],
    )

    if (date) {
      date = today(date)
      indisponibilities = indisponibilities.filter((hra) => {
        const dateStart = today(hra.dateStart)

        if (date && dateStart.getTime() <= date.getTime()) {
          if (hra.dateStop) {
            const dateStop = today(hra.dateStop)
            if (dateStop.getTime() >= date.getTime()) {
              return true
            }
          } else {
            // return true if they are no end date
            return true
          }
        }

        return false
      })
    }

    return indisponibilities
  }

  /**
   * Mise à jour d'une fiche avec son ID et sur le serveur
   * @param orignalObject
   * @param params
   * @returns
   */
  async updatePersonById(orignalObject: HumanResourceInterface, params: Object): Promise<HumanResourceInterface | null> {
    // Un autosave ne doit pas renvoyer les champs non modifiés d'une ancienne copie de la fiche.
    const hr = {
      ...(orignalObject.id && orignalObject.id > 0 ? { id: orignalObject.id } : orignalObject),
      ...params,
    }
    return await this.updateRemoteHR(hr)
  }

  /**
   * API mise à jour d'une fiche sur le serveur
   * @param hr
   * @returns
   */
  async updateRemoteHR(hr: any) {
    return this.serverService
      .post(`human-resources/update-hr`, {
        hr,
        backupId: this.backupId.getValue(),
      })
      .then((response) => {
        const newHR = this.formatHR(response.data)

        const hrBackups = this.backups.getValue()
        const backupIndex = hrBackups.findIndex((b) => b.id === this.backupId.getValue())
        if (backupIndex !== -1) {
          hrBackups[backupIndex].date = newHR.updatedAt
          this.backups.next(hrBackups)
        }
        return newHR
      })
  }

  /**
   * API Suppression d'une situation d'une fiche
   * @param situationId
   * @returns
   */
  removeSituation(situationId: number, forceAlert: boolean = true) {
    if (!forceAlert || confirm('Supprimer cette situation ?')) {
      return this.serverService.delete(`human-resources/remove-situation/${situationId}`).then((response) => {
        const newHR = this.formatHR(response.data)

        const hrBackups = this.backups.getValue()
        const backupIndex = hrBackups.findIndex((b) => b.id === this.backupId.getValue())
        if (backupIndex !== -1) {
          hrBackups[backupIndex].date = newHR.updatedAt
          this.backups.next(hrBackups)
        }

        return newHR
      })
    }

    return false
  }

  /**
   * Calcul de l'ETP à une date d'une fiche (etp - indispos)
   * @param referentielId
   * @param date
   * @param hr
   * @returns
   */
  getEtpByDateAndPerson(referentielId: number, date: Date, hr: HumanResourceInterface) {
    const situation = this.findSituation(hr, date)

    if (situation && situation.category && situation.category.id) {
      const activitiesFiltred = (situation.activities || []).filter((a: any) => a.contentieux && a.contentieux.id === referentielId)
      const indispoFiltred = this.findAllIndisponibilities(hr, date)
      let reelEtp = 0
      const isIndispoRef = this.allIndisponibilityReferentielIds.includes(referentielId)
      if (isIndispoRef) {
        reelEtp = situation.etp
      } else {
        reelEtp = 0
        const isIndispoRef = this.allIndisponibilityReferentielIds.includes(referentielId)
        if (isIndispoRef) {
          reelEtp = situation.etp
        } else {
          reelEtp = situation.etp - sumBy(indispoFiltred, 'percent') / 100
        }
      }
      if (reelEtp < 0) {
        reelEtp = 0
      }

      return {
        etp: (reelEtp * sumBy(activitiesFiltred, 'percent')) / 100,
        situation,
        indisponibilities: indispoFiltred,
      }
    }

    return {
      etp: null,
      situation: null,
    }
  }

  /**
   * Control de l'ensemble des indispo qu'il n'y ai pas plus de 100% à une date donnée
   * @param human
   * @param indisponibilities
   * @returns
   */
  controlIndisponibilities(human: HumanResourceInterface, indisponibilities: RHActivityInterface[]) {
    let listAllDates: Date[] = []
    listAllDates = listAllDates.concat(indisponibilities.filter((i) => i.dateStart).map((s) => today(s.dateStart)))
    listAllDates = listAllDates.concat(indisponibilities.filter((i) => i.dateStop).map((s) => today(s.dateStop)))
    const minDate = minBy(listAllDates, (d) => d.getTime())
    let maxDate = maxBy(listAllDates, (d) => d.getTime())

    if (!minDate || !maxDate) {
      return null
    }

    const currentDate = new Date(minDate)
    let idOfIndisponibilities: number[] = []
    let errorsList = []
    while (currentDate.getTime() <= maxDate.getTime()) {
      const findedIndispo = human ? this.findAllIndisponibilities({ ...human, indisponibilities }, currentDate) : []

      if (JSON.stringify(idOfIndisponibilities) !== JSON.stringify(findedIndispo.map((f) => f.id))) {
        idOfIndisponibilities = findedIndispo.map((f) => f.id)

        const totalPercent = sumBy(findedIndispo, 'percent')
        if (totalPercent > 100) {
          errorsList.push({
            date: new Date(currentDate),
            percent: totalPercent,
          })
        }
      }

      currentDate.setDate(currentDate.getDate() + 1)
    }

    return errorsList.length
      ? errorsList
          .map(
            (r) =>
              `Le ${(r.date.getDate() + '').padStart(2, '0')} ${getShortMonthString(r.date)} ${r.date.getFullYear()} vous seriez à ${
                r.percent
              }% d'indisponibilité.`,
          )
          .join(', ')
      : null
  }

  /**
   * API appel au serveur pour lister les effectifs d'une juridiction à une date précise
   * @param backupId
   * @param date
   * @param contentieuxIds
   * @param categoriesIds
   * @param endPeriodToCheck
   * @param extractor
   * @returns
   */
  async onFilterList(
    workspaceId: number | null,
    date: Date,
    contentieuxIds: number[] | null,
    subContentieuxIds: number[] | null,
    categoriesIds: number[],
    endPeriodToCheck?: Date,
    extractor?: boolean,
  ) {
    return this.serverService
      .post(`human-resources/filter-list`, {
        workspaceId,
        date,
        contentieuxIds,
        categoriesIds,
        subContentieuxIds,
        extractor: extractor ? extractor : false,
        endPeriodToCheck,
      })
      .then((data) => {
        if (this.lastBackupId !== workspaceId) {
          this.tmpComponentIdsCanBeView = []
          this.componentIdsCanBeView.next([])
          this.lastBackupId = workspaceId
        }
        return data.data
      })
  }

  /**
   * API appel au serveur pour lister les effectifs d'une juridiction à une date précise
   * @param backupId
   * @param date
   * @param contentieuxId
   */
  async onLightFilterList(backupId: number, date: Date, contentieuxId: number | null) {
    return this.serverService
      .post(`human-resources/light-filter-list`, {
        backupId,
        date,
        contentieuxId,
      })
      .then((data) => {
        return data.data
      })
  }

  /**
   * API appel au serveur pour retourner les détails d'une fiche
   * @param hrId
   * @returns
   */
  loadRemoteHR(hrId: number): Promise<HumanResourceInterface | null> {
    return this.serverService.get(`human-resources/read-hr/${hrId}`).then((response) => this.formatHR(response.data))
  }

  needIdToLoad(hrId: number) {
    this.tmpComponentIdsCanBeView.push(hrId)

    if (!this.interfaceWatcherTmp) {
      this.startWatcherTmp()
    }
  }

  startWatcherTmp() {
    this.interfaceWatcherTmp = setInterval(() => {
      const nbFiche = 20
      const newIds = this.tmpComponentIdsCanBeView.slice(0, nbFiche)
      const oldIds = this.componentIdsCanBeView.getValue()
      this.componentIdsCanBeView.next([...oldIds, ...newIds])
      this.tmpComponentIdsCanBeView = this.tmpComponentIdsCanBeView.slice(nbFiche)

      if (this.tmpComponentIdsCanBeView.length === 0) {
        this.stopWatcherTmp()
      }
    }, 100)
  }

  stopWatcherTmp() {
    if (this.interfaceWatcherTmp) {
      clearInterval(this.interfaceWatcherTmp)
      this.interfaceWatcherTmp = null
    }
  }

  /**
   * ETPT pris en compte dans les totaux du panorama et du ventilateur.
   * Sur une juridiction, c'est la part ventilée sur ce lieu.
   * Sur un arrondissement, c'est l'ETPT entier.
   */
  etptDisplayed(hr: { etp?: number | null; hasIndisponibility?: number | null; currentActivities?: RHActivityInterface[]; backupId?: number | null }) {
    let realETP = (hr.etp || 0) - (hr.hasIndisponibility as number)
    if (realETP < 0 || isNaN(realETP)) realETP = 0

    const backupId = this.backupIdS()
    if (backupId == null || backupId <= 0) return realETP

    const arrondissement = this.contentieuxReferentielArrondissement.getValue()
    const referentiel = arrondissement.length ? arrondissement : this.contentieuxReferentiel.getValue()
    const scale = etptScale(hr.currentActivities, backupId, hr.backupId, contentieuxChildToParent(referentiel))
    return realETP * scale
  }

  /**
   * Calculate sub categories
   */
  calculateSubCategories(list: HumanResourceInterface[] = []) {
    let subTotalEtp: { [key: string]: { etpt: number; total: number } } = {
      titulaire: {
        etpt: 0,
        total: 0,
      },
      placé: {
        etpt: 0,
        total: 0,
      },
      contractuel: {
        etpt: 0,
        total: 0,
      },
    }
    list.map((h: any) => {
      const realETP = this.etptDisplayed(h)
      if (h.fonction) {
        switch (h.fonction.position) {
          case 'Titulaire':
            subTotalEtp['titulaire'].etpt += realETP
            subTotalEtp['titulaire'].total += 1
            break
          case 'Placé':
            subTotalEtp['placé'].etpt += realETP
            subTotalEtp['placé'].total += 1
            break
          case 'Contractuel':
            subTotalEtp['contractuel'].etpt += realETP
            subTotalEtp['contractuel'].total += 1
            break
        }
      }
    })

    return subTotalEtp
  }

  removeAlert(tag: string) {
    const index = this.alertList().indexOf(tag)
    if (index !== -1) {
      this.alertList.update((list) => list.filter((t) => t !== tag))
    }
  }

  async copyPerson(agentId: number, situationId: number | null) {
    return this.serverService
      .post(`human-resources/copy-agent`, {
        agentId,
        situationId,
      })
      .then((response) => response.data)
  }

  /**
   * Une juridiction (id positif) est autorisée si elle est dans la liste de l'utilisateur.
   * Un arrondissement (id négatif) l'est seulement avec un accès complet au groupe.
   */
  private isWorkspaceAllowed(id: number, backups: BackupInterface[]): boolean {
    if (!Number.isFinite(id) || id === 0) {
      return false
    }

    if (id > 0) {
      return backups.some((backup) => backup.id === id)
    }

    return this.juridictionGroups().some((group) => group.id === id * -1 && !!group.fullAccess)
  }

  onSelectBackupOrGroup(backupIdOrGroupId: number | null) {
    if (backupIdOrGroupId === null || backupIdOrGroupId < 0) {
      this.hrBackup.next(null)
      return
    }

    const bk: BackupInterface | undefined = this.backups.getValue().find((b) => b.id === backupIdOrGroupId)
    this.hrBackup.next(bk || null)
  }
}
