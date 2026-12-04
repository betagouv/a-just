import { Component, inject, Input, OnChanges, OnDestroy } from '@angular/core'
import { HumanResourceSelectedInterface } from '../../workforce/workforce.page'
import { sortBy } from 'lodash'
import { CommonModule } from '@angular/common'
import { MainClass } from '../../../libs/main-class'
import { UserService } from '../../../services/user/user.service'
import { today } from '../../../utils/dates'
import { MatIconModule } from '@angular/material/icon'
import { RouterLink } from '@angular/router'
import { NgxPaginationModule } from 'ngx-pagination'
import { SectionNavComponent } from '../../../components/section-nav/section-nav.component'

interface sortButtonsInterface {
  label: string
  isReverse: boolean
}

interface listToPrintInterface {
  category: string
  hr: HumanResourceSelectedInterface[]
}

/**
 * Page de la liste des fiches (magistrats, greffier ...)
 */
@Component({
  selector: 'workforce-change',
  standalone: true,
  imports: [CommonModule, MatIconModule, RouterLink, NgxPaginationModule, SectionNavComponent],
  templateUrl: './workforce-change.component.html',
  styleUrls: ['./workforce-change.component.scss'],
})
export class WorkforceChangeComponent extends MainClass implements OnChanges, OnDestroy {
  userService = inject(UserService)
  @Input() listArrivals: HumanResourceSelectedInterface[] = []
  @Input() listDepartures: HumanResourceSelectedInterface[] = []
  @Input() listUnavailabilities: HumanResourceSelectedInterface[] = []
  @Input() totalWorkforce: number = 0
  /**
   * Page actuelle (pagination)
   */
  currentPage = 0
  /**
   * Bouttons de trie (Nom, Affectation, Départ, Début indispo, Fin indispo ) à afficher et leur statut (actif/non-actif)
   */
  sortButtonsStates: sortButtonsInterface[] = [
    {
      label: 'name',
      isReverse: false,
    },
    {
      label: 'assignment',
      isReverse: false,
    },
    {
      label: 'departures',
      isReverse: false,
    },
    {
      label: 'arrivals',
      isReverse: false,
    },
    {
      label: 'indispoStart',
      isReverse: false,
    },
    {
      label: 'indispoEnd',
      isReverse: false,
    },
  ]
  /**
   * Liste des effectifs à afficher sur le panorama
   */
  listToPrint: listToPrintInterface = {
    category: 'departures',
    hr: [],
  }

  /**
   * Constructor
   */
  constructor() {
    super()
  }

  /**
   * Initialisation des datas au chargement de la page
   */
  ngOnChanges() {
    this.selectCategory(this.listToPrint.category)
  }

  /**
   * Changement de la liste à afficher selon la categorie (Arrivées, Départs, Indisponibiltiés) sélectionnée
   */
  selectCategory(category: string) {
    switch (category) {
      case 'arrivals':
        this.listToPrint.hr = this.listArrivals
        break
      case 'unavailabilities':
        this.listToPrint.hr = this.listUnavailabilities
        break
      default:
        this.listToPrint.hr = this.listDepartures
        break
    }

    this.listToPrint.category = category

    this.currentPage = 0
  }

  /**
   * Evaluation d'une situation pour déterminer si elle est dans le future ou actuel
   */
  isSituationComing(date: Date | null) {
    const now = today()

    if (date && date > now) {
      return true
    }
    return false
  }

  /**
   * Trie de la liste à afficher selon le boutton de trie sélectionné
   */
  orderList(category: string) {
    let button: sortButtonsInterface | undefined = this.sortButtonsStates.find((button) => button.label === category)

    switch (category) {
      case 'name':
        if (button) {
          this.listToPrint.hr = sortBy(this.listToPrint.hr, [
            (h: HumanResourceSelectedInterface) => {
              return `${h.lastName} ${h.firstName}`.toLowerCase()
            },
          ])
        }
        break
      case 'assignment':
        if (button) {
          this.listToPrint.hr = sortBy(this.listToPrint.hr, [
            (h: HumanResourceSelectedInterface) => {
              // @ts-ignore
              return `${h.totalAffected}`
            },
          ])
        }
        break
      case 'departures':
        if (button) {
          this.listToPrint.hr = sortBy(this.listToPrint.hr, [
            (h: HumanResourceSelectedInterface) => {
              // @ts-ignore
              return new Date(`${h.dateEnd}`)
            },
          ])
        }
        break
      case 'arrivals':
        if (button) {
          this.listToPrint.hr = sortBy(this.listToPrint.hr, [
            (h: HumanResourceSelectedInterface) => {
              // @ts-ignore
              return new Date(`${h.situations[0].dateStart}`)
            },
          ])
        }
        break
      case 'indispoStart':
        if (button) {
          this.listToPrint.hr = sortBy(this.listToPrint.hr, [
            (h: HumanResourceSelectedInterface) => {
              // @ts-ignore
              return new Date(`${h.indisponibilities[0].dateStart}`)
            },
          ])
        }
        break
      case 'indispoEnd':
        if (button) {
          this.listToPrint.hr = sortBy(this.listToPrint.hr, [
            (h: HumanResourceSelectedInterface) => {
              // @ts-ignore
              return new Date(`${h.indisponibilities[0].dateStop}`)
            },
          ])
        }
        break
    }
    if (button) {
      if (button.isReverse) this.listToPrint.hr.reverse()
      button.isReverse = !button.isReverse
    }
    this.sortButtonsStates.map((button) => (button.label !== category ? (button.isReverse = false) : null))
  }

  /**
   * Destruction du composant
   */
  ngOnDestroy() {}
}
