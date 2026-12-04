import { Component, Input, OnChanges, OnDestroy, effect, inject } from '@angular/core'
import { HumanResourceSelectedInterface, listFormatedInterface } from '../../workforce/workforce.page'
import { CommonModule } from '@angular/common'
import { FormsModule } from '@angular/forms'
import { MainClass } from '../../../libs/main-class'
import { HumanResourceService } from '../../../services/human-resource/human-resource.service'
import { ServerService } from '../../../services/http-server/server.service'
import { sortDates, today } from '../../../utils/dates'
import { ucFirst } from '../../../utils/string'
import { fixDecimal } from '../../../utils/numbers'
import { UserService } from '../../../services/user/user.service'

/**
 * Interface pour agencer la page
 */
interface listFormatedWithDatasInterface extends listFormatedInterface {
  /**
   * Nombre d'agents de la categorie
   */
  nbPerson?: number
  /**
   * Total ETPT de la categorie
   */
  etpt?: number
  /**
   * Titre de la categorie
   */
  headerLabel?: string
  /**
   * Poste
   */
  poste?: { label: string; etpt: number; total: number }[]
}

interface cleInterface {
  juridiction_id: number
  category_id: number
  value: number
}

/**
 * Page de la liste des fiches (magistrats, greffier ...)
 */
@Component({
  selector: 'workforce-composition',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './workforce-composition.component.html',
  styleUrls: ['./workforce-composition.component.scss'],
})
export class WorkforceCompositionComponent extends MainClass implements OnChanges, OnDestroy {
  /**
   * Service de la ressource humaine
   */
  humanResourceService = inject(HumanResourceService)
  /**
   * Service de la connexion au serveur
   */
  serverService = inject(ServerService)
  /**
   * Service de l'utilisateur
   */
  userService = inject(UserService)
  /**
   * Filter categories to view
   */
  @Input() categoriesFiltered: number[] | null = null
  /**
   * Liste formatée des RH (passée par le parent)
   */
  @Input() listFormated: listFormatedInterface[] = []
  /**
   * Liste de toutes les personnes (passée par le parent)
   */
  @Input() allPersons: HumanResourceSelectedInterface[] = []
  /**
   * Liste filtré pour l'affichage
   */
  listFormatedFiltered: listFormatedWithDatasInterface[] = []
  /**
   * Cle
   */
  cleByCategory: cleInterface[] | null = null
  /**
   * on add delay to time out
   */
  onTimeoutLoad: any[] = [null, null, null]

  /**
   * Constructor
   */
  constructor() {
    super()

    effect(() => {
      const workspace = this.humanResourceService.workspaceSelected()
      if (workspace) {
        this.getAllCle()
      }
    })

    this.watch(
      this.humanResourceService.contentieuxReferentielArrondissement.subscribe(() => {
        if (this.listFormated?.length) this.formatList()
      }),
    )
  }

  /**
   * Destruction du composant
   */
  ngOnDestroy() {
    this.watcherDestroy()
  }

  /**
   * Initialisation des datas au chargement de la page
   */
  ngOnChanges() {
    if (this.listFormated && this.listFormated.length > 0) {
      this.formatList()
    }
  }

  /**
   * Formate la liste pour l'affichage
   */
  formatList() {
    const listReturn: listFormatedInterface[] = this.listFormated
    this.listFormatedFiltered = listReturn
      .filter((category: any) => this.categoriesFiltered === null || (this.categoriesFiltered && this.categoriesFiltered.indexOf(category.categoryId) !== -1))
      .map((category: any) => {
        const listAgent = category.hr || []
        let etpt = 0
        listAgent.map((agent: any) => {
          etpt += this.humanResourceService.etptDisplayed(agent)
        })

        // Ajout des personnes qui n'ont pas de ventilation
        this.allPersons
          .filter(
            (person: any) =>
              !person.isIn &&
              person.dateStart &&
              sortDates(today(person.dateStart), today(), false) <= 0 &&
              person.situations &&
              person.situations.length &&
              person.situations[person.situations.length - 1].dateStart &&
              sortDates(today(person.situations[person.situations.length - 1].dateStart), today(), false) > 0 &&
              person.category,
          )
          .map((person: any) => {
            if (category.categoryId === person.category?.id && !listAgent.find((h: any) => h.id === person.id)) {
              // console.log('agent add by force', person)
              listAgent.push(person)
            }
          })

        const poste: { label: string; etpt: number; total: number }[] = []
        if (category.categoryId <= 2) {
          let subTotalEtp: {
            [key: string]: { etpt: number; total: number }
          } = this.humanResourceService.calculateSubCategories(category?.hr || [])
          Object.entries(subTotalEtp).map((key) => {
            poste.push({
              label: ucFirst(key[1].total > 1 ? key[0] + 's' : key[0]),
              etpt: key[1].etpt,
              total: key[1].total,
            })
          })
        }

        return {
          ...category,
          headerLabel: category.label && category.label.includes('Magistrat') ? 'Siège' : category.label,
          nbPerson: listAgent.length,
          etpt: fixDecimal(etpt),
          poste,
        }
      })
  }

  saveCLE(value: EventTarget | null, category: listFormatedWithDatasInterface, index: number) {
    if (this.onTimeoutLoad && this.onTimeoutLoad[index]) {
      clearTimeout(this.onTimeoutLoad[index])
    }

    if (value) {
      this.onTimeoutLoad[index] = setTimeout(() => {
        this.onTimeoutLoad[index] = null
        this.serverService
          .put('juridictions-details/update-cle', {
            juridictionId: this.humanResourceService.backupId.getValue(),
            categoryId: category.categoryId,
            value: (document.getElementById('cle-' + category.categoryId) as HTMLInputElement).value,
          })
          .then((r) => {
            return r.data
          })
      }, 500)
    }
  }

  getCLE(category: listFormatedWithDatasInterface) {
    if (this.humanResourceService.backupId.getValue()) {
      let res = null
      this.cleByCategory?.map((x) => {
        if (x.category_id === category.categoryId) res = x.value
      })
      return res
    }

    return ''
  }

  async getAllCle() {
    this.cleByCategory = await this.serverService
      .post('juridictions-details/get-cle', {
        juridictionId: this.humanResourceService.backupId.getValue(),
      })
      .then((r) => {
        return r.data
      })
  }
}
