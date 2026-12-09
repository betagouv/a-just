import { Component, computed, effect, ElementRef, inject, OnDestroy, OnInit, ViewChild } from '@angular/core'
import { listFormatedInterface, HumanResourceSelectedInterface } from '../workforce/workforce.page'
import { sumBy } from 'lodash'
import { WrapperComponent } from '../../components/wrapper/wrapper.component'
import { SectionNavComponent, SectionNavItem } from '../../components/section-nav/section-nav.component'
import { PanoramaAlertComponent } from './panorama-alert/panorama-alert.component'
import { WorkforceCompositionComponent } from './workforce-composition/workforce-composition.component'
import { RecordsUpdateComponent } from './records-updates/records-update.component'
import { WorkforceChangeComponent } from './workforce-change/workforce-change.component'
import { ActivitiesLastDisponibilitiesComponent } from './activities-last-disponibilities/activities-last-disponibilities.component'
import { ActivitiesLastModificationsComponent } from './activities-last-modifications/activities-last-modifications.component'
import { MainClass } from '../../libs/main-class'
import { dateAddDays, today } from '../../utils/dates'
import { HRCategorySelectedInterface } from '../../interfaces/hr-category'
import { UserService } from '../../services/user/user.service'
import { HumanResourceService } from '../../services/human-resource/human-resource.service'
import { userCanViewContractuel, userCanViewGreffier, userCanViewMagistrat } from '../../utils/user'
import { BackupInterface } from '../../interfaces/backup'
import { CommonModule } from '@angular/common'
import { ActivitiesToCompleteComponent } from './activities-to-complete/activities-to-complete.component'
import { RHActivityInterface } from '../../interfaces/rh-activity'
import { IntroJSStep } from '../../services/tour/tour.service'
import { RouterModule } from '@angular/router'

/**
 * Page de la liste des fiches (magistrats, greffier ...)
 */
@Component({
  standalone: true,
  imports: [
    WrapperComponent,
    SectionNavComponent,
    PanoramaAlertComponent,
    WorkforceCompositionComponent,
    RecordsUpdateComponent,
    WorkforceChangeComponent,
    ActivitiesLastDisponibilitiesComponent,
    ActivitiesLastModificationsComponent,
    ActivitiesLastModificationsComponent,
    CommonModule,
    ActivitiesToCompleteComponent,
    RouterModule,
  ],
  templateUrl: './panorama.page.html',
  styleUrls: ['./panorama.page.scss'],
})
export class PanoramaPage extends MainClass implements OnInit, OnDestroy {
  userService = inject(UserService)
  humanResourceService = inject(HumanResourceService)
  readonly sectionItems = computed(() => {
    const items: SectionNavItem[] = []
    if (this.userService.canViewVentilation()) items.push({ id: 'effectif', label: 'Effectifs' })
    if (this.userService.canViewActivities()) items.push({ id: 'activites', label: "Données d'activité" })
    return items
  })
  /**
   * Dom du titre des activites
   */
  @ViewChild('titleActivities') domTitleActivities?: ElementRef<HTMLElement>
  /**
   * Date selected
   */
  dateSelected: Date = new Date()
  /**
   * Date de fin de requête
   */
  dateStart: Date = dateAddDays(new Date(), -15)
  /**
   * Date de début de requête
   */
  dateEnd: Date = dateAddDays(new Date(), +15)
  /**
   * Date de début de requête
   */
  now: Date = new Date()
  /**
   * liste première requête
   */
  firstList: listFormatedInterface[] = []
  /**
   * Liste seconde requête
   */
  secondList: listFormatedInterface[] = []
  /**
   * Peux voir l'interface magistrat
   */
  canViewMagistrat: boolean = false
  /**
   * Peux voir l'interface greffier
   */
  canViewGreffier: boolean = false
  /**
   * Peux voir l'interface contractuel
   */
  canViewContractuel: boolean = false
  /**
   * En cour de chargement
   */
  isLoading: boolean = false
  /**
   * liste des catégories filtrées
   */
  categoriesFilterList: HRCategorySelectedInterface[] = []
  /**
   * Liste des ids catégories
   */
  categoriesFilterListIds: number[] = []
  /**
   * Identifiants des contentieux selectionnés
   */
  selectedReferentielIds: number[] = []
  /**
   * Liste formatée contenant l'ensemble des informations nécessaire au chargement de la page
   */
  listFormated: listFormatedInterface[] = []
  /**
   * Liste total des agents
   */
  allPersons: HumanResourceSelectedInterface[] = []
  /**
   *  Liste des personnes ayant une date de départ dans les 15 prochains jours ou les 15 derniers jours
   */
  listDepartures: HumanResourceSelectedInterface[] = []
  /**
   *  Liste des personnes ayant une date de début dans les 15 prochains jours ou les 15 derniers jours
   */
  listArrivals: HumanResourceSelectedInterface[] = []
  /**
   * Liste des personnes non disponibles dans les 15 prochains jours ou les 15 derniers jours
   */
  listUnavailabilities: HumanResourceSelectedInterface[] = []
  /**
   * Total des effectifs à afficher
   */
  totalWorkforce: number = 0
  /**
   * Section visible dans le panorama
   */
  currentSection = 'effectif'
  /**
   * Filter categories to view
   */
  categoriesFiltered: number[] | null = null
  /**
   * Intro JS Steps
   */
  introSteps: IntroJSStep[] = [
    {
      target: '#wrapper-contener',
      title: 'Panorama',
      intro:
        `Cette page vous offre un aperçu en un coup d'œil de la mise à jour des informations enregistrées dans l'espace ` +
        (this.isTJ() ? 'du TJ' : 'de la CA') +
        '.',
    },
    {
      target: '.effectifs-panels',
      title: "Les données d'effectifs",
      intro:
        "Récapitulent l'ensemble des ressources humaines à date, la situation des agents de la " +
        (this.isTJ() ? 'juridiction' : "cour d'appel") +
        ' et les éventuels changements dans les 3 derniers et 3 prochains mois.',
    },
    {
      target: '.wordforce-composition',
      title: 'La composition des effectifs',
      intro: 'À la date du jour. Vous pouvez aussi renseigner la CLE pour la comparer à votre situation actuelle.',
    },
    {
      target: '.records-update',
      title: 'Pourcentage et date de mise à jour',
      intro:
        `Ici, visualisez et <b>priorisez les tâches à effectuer</b>, pour vous ou vos équipes.<br/><br/>Veillez à ce que ces données soient à jour et actualisées afin de disposer d'une vision précise et fine de la mobilisation des ressources humaines dans la ` +
        (this.isTJ() ? 'juridiction' : "cour d'appel") +
        '.',
    },
    {
      target: 'workforce-change',
      title: 'Changements récents',
      intro:
        "Cet espace rassemble les <b>arrivées, départs ou indisponibilités</b> enregistrés dans le ventilateur pour les 3 derniers et 3 prochains mois. Vous pouvez ainsi pré-renseigner dans la fiche des agents une date prévisionnelle de départ, de retour d'indisponibilité ou d'arrivée et la modifier si vous découvrez qu'elle a évolué.",
    },
  ]

  stepsOnlyForTJ: IntroJSStep[] = [
    {
      target: '#activites',
      title: "Données d'activité",
      intro: "Voici une vue d'ensemble de vos données présentes dans A-JUST.",
    },
    {
      target: 'activities-last-disponibilities',
      title: 'Dernières données disponibles',
      intro: `Visualisez en un coup d'œil quelles données sont présentes dans A-JUST ce jour. Si nécessaire, ajustez les entrées, sorties et stocks sur l'un ou l'autre des contentieux pour fiabiliser, avec vos données locales, les restitutions qui seront élaborées par l'outil.`,
    },
    {
      target: 'activities-to-complete',
      title: 'Données à compléter',
      intro: `Retrouvez ici la liste des contentieux pour lesquels aucune donnée, pré-alimentée ou AJUSTée, n'est disponible pour les 12 derniers, les 3 derniers ou pour le seul dernier mois de données, afin que vous puissiez aisément les compléter selon vos besoins.`,
    },
    {
      target: 'activities-last-modifications',
      title: 'Dernières modifications',
      intro:
        `Effectuées sur vos données d'activité par les différents agents de la ` + (this.isTJ() ? 'juridiction' : "cour d'appel") + " utilisateurs d'A-JUST. ",
    },
  ]

  lastStep: IntroJSStep = {
    target: '.contact-us',
    title: 'Je passe à la suite :',
    intro:
      'Nous vous conseillons de commencer par renseigner la situation de vos agents. Rendez-vous sur le ventilateur !<div class="intro-js-action"><a href="/ventilations">J\'accède au ventilateur</a></div>',
  }

  /**
   * Constructor
   */
  constructor() {
    super()

    effect(() => {
      const workspace = this.humanResourceService.workspaceSelected()
      const canViewVentilation = this.userService.canViewVentilation()
      if (workspace && canViewVentilation) {
        this.onFilterList()
      }
    })
  }

  /**
   * Initialisation des datas au chargement de la page
   */
  ngOnInit() {
    if (!this.userService.canViewPanorama()) {
      this.userService.redirectToHome()
    }

    this.watch(
      this.userService.user.subscribe((u) => {
        this.canViewMagistrat = userCanViewMagistrat(u)
        this.canViewGreffier = userCanViewGreffier(u)
        this.canViewContractuel = userCanViewContractuel(u)

        if (this.userService.isCa()) this.introSteps = [...this.introSteps, this.lastStep]
        else this.introSteps = [...this.introSteps, ...this.stepsOnlyForTJ, this.lastStep]

        try {
          // @ts-ignore
          this.introSteps[this.introSteps.length - 1]['actions']['onClickToIntro'].enable = this.userService.canViewVentilation()
        } catch (err) {}
      }),
    )
  }

  scrollToSection(id: string, container: HTMLElement) {
    const target = container.querySelector<HTMLElement>('#' + id)
    if (!target) return
    const maxScroll = container.scrollHeight - container.clientHeight
    const targetTop = container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top
    // Keep distinct destinations when the alert pushes both headings past the last scroll position.
    const sharesBottomWithActivities = id === 'effectif' && this.domTitleActivities && Math.ceil(targetTop) >= maxScroll - 1
    const top = sharesBottomWithActivities ? 0 : Math.min(targetTop, maxScroll)
    if (top === container.scrollTop) this.currentSection = id
    container.scrollTo({ top, behavior: 'smooth' })
  }

  updateCurrentSection(container: HTMLElement) {
    const activitiesTop = this.domTitleActivities?.nativeElement.getBoundingClientRect().top
    const atBottom = container.scrollTop > 0 && container.scrollTop + container.clientHeight >= container.scrollHeight - 1
    const viewingActivities = activitiesTop !== undefined && (activitiesTop <= container.getBoundingClientRect().top + 1 || atBottom)
    this.currentSection = viewingActivities ? 'activites' : 'effectif'
  }

  /**
   * Filtre liste RH
   */
  onFilterList() {
    this.isLoading = true
    this.categoriesFiltered = null

    this.humanResourceService
      .onFilterList(this.humanResourceService.backupIdS() || null, this.dateSelected, null, null, [1, 2, 3])
      .then(({ allPersons, list }) => {
        this.listFormated = list.map((l: any) => ({
          ...l,
          hr: l.hr.map((h: any) => ({
            ...h,
            dateSart: h.dateStart ? new Date(h.dateSart) : null,
            dateEnd: h.dateEnd ? new Date(h.dateEnd) : null,
          })),
        }))
        this.allPersons = allPersons.map((p: any) => ({
          ...p,
          dateSart: p.dateStart ? new Date(p.dateSart) : null,
          dateEnd: p.dateEnd ? new Date(p.dateEnd) : null,
        }))
        this.formatDatasToVisualise()
      })
  }

  /**
   * Format datas to visualise
   */
  formatDatasToVisualise() {
    let hrList: HumanResourceSelectedInterface[] = []

    hrList = this.allPersons.filter(
      (hr) =>
        this.categoriesFiltered === null ||
        (this.categoriesFiltered && this.categoriesFiltered.length && hr?.category && this.categoriesFiltered[0] === hr?.category.id),
    )

    const contentieux = this.humanResourceService.contentieuxReferentielOnly.getValue().map((contentieux) => contentieux.id)

    hrList.map((hr) => {
      const activityPercent = sumBy(
        (hr.currentActivities || []).filter((c) => contentieux.includes(c.contentieux.id)),
        'percent',
      )

      hr.totalAffected = this.fixDecimal(activityPercent)
      hr.currentActivities = (hr.currentActivities || []).filter((c) => contentieux.includes(c.contentieux.id))
    })

    let fifteenDaysLater = today(this.dateSelected)
    fifteenDaysLater.setMonth(fifteenDaysLater.getMonth() + 3)

    let fifteenDaysBefore = today(this.dateSelected)
    fifteenDaysBefore.setMonth(fifteenDaysBefore.getMonth() - 3)

    this.listDepartures = []
    this.listArrivals = []
    this.listUnavailabilities = []

    for (let i = 0; i < hrList.length; i++) {
      const hr = hrList[i]
      if (!hr.firstName || !hr.lastName || (hr.situations && hr.situations.length === 0)) {
        continue
      }

      // Indisponibilité
      // @ts-ignore
      if (hr.indisponibilities.length > 0) {
        // @ts-ignore
        const list = hr.indisponibilities.filter((elem) => {
          const dateStart = today(elem.dateStart).getTime()
          const dateStop = elem.dateStop ? today(elem.dateStop).getTime() : null

          return (
            (dateStart >= fifteenDaysBefore.getTime() && dateStart <= fifteenDaysLater.getTime()) ||
            (dateStop !== null && dateStop >= fifteenDaysBefore.getTime() && dateStop <= fifteenDaysLater.getTime())
          )
        })

        const finalList = list.reduce((elem: RHActivityInterface | null, current) => {
          const currentDiff = Math.abs(today(current.dateStart).getTime() - today().getTime())
          const elemDiff = elem ? Math.abs(today(elem.dateStart).getTime() - today().getTime()) : Infinity

          return currentDiff < elemDiff ? current : elem
        }, null)

        if (finalList && !this.listUnavailabilities.includes(hr)) {
          this.listUnavailabilities.push({
            ...hr,
            indisponibilities: [finalList],
          })
        }
      }

      // Arrivé
      // @ts-ignore
      if (hr.dateStart) {
        if (
          // @ts-ignore
          today(hr.dateStart).getTime() >= fifteenDaysBefore.getTime() &&
          // @ts-ignore
          today(hr.dateStart).getTime() <= fifteenDaysLater.getTime()
        ) {
          if (!this.listArrivals.includes(hr)) {
            this.listArrivals.push(hr)
          }
        }
      }

      //Départ
      // @ts-ignore
      if (hr.dateEnd) {
        if (
          // @ts-ignore
          today(hr.dateEnd).getTime() >= fifteenDaysBefore.getTime() &&
          // @ts-ignore
          today(hr.dateEnd).getTime() <= fifteenDaysLater.getTime()
        ) {
          if (!this.listDepartures.includes(hr)) {
            this.listDepartures.push(hr)
          }
        }
      }
    }

    this.totalWorkforce = this.listDepartures.length + this.listArrivals.length + this.listUnavailabilities.length
    this.isLoading = false
  }

  // /**
  //  * Récuperer le type de l'app
  //  */
  // getInterfaceType() {
  //   return this.userService.interfaceType === 1 ? "cour d'appel" : 'tribunal judiciaire'
  // }

  isTJ() {
    return this.userService.interfaceType !== 1
  }

  /**
   * Destruction du composant
   */
  ngOnDestroy() {
    this.watcherDestroy()
  }

  /**
   * Selection des categories pour filtrer les visualisations
   */
  onSelectCategories(category: number | null = null) {
    if (category === null || (this.categoriesFiltered && this.categoriesFiltered[0] === category)) {
      this.categoriesFiltered = null
    } else {
      this.categoriesFiltered = [category]
    }

    this.formatDatasToVisualise()
  }
}
