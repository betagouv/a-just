
import { Component, inject } from '@angular/core'
import { UserService } from '../../../services/user/user.service'
import { HumanResourceService } from '../../../services/human-resource/human-resource.service'

/**
 * Bandeau d'accueil du panorama
 */
@Component({
  selector: 'panorama-alert',
  standalone: true,
  imports: [],
  templateUrl: './panorama-alert.component.html',
  styleUrls: ['./panorama-alert.component.scss'],
})
export class PanoramaAlertComponent {
  /**
   * Affiche ou masque le bandeau
   */
  showPanel: boolean = true
  /**
   * Service utilisateur
   */
  userService = inject(UserService)
  /**
   * Service des effectifs
   */
  humanResourceService = inject(HumanResourceService)

  /**
   * Libellé du tribunal sélectionné pour le texte d’accueil dédié
   */
  getSelectedTribunalLabel(): string | null {
    if (this.humanResourceService.isTPRX()) return 'tribunal de proximité'
    if (this.userService.isTJ() && !this.humanResourceService.isArrondissement()) return 'tribunal judiciaire'
    return null
  }

  /**
   * Récuperer le type de l'app
   */
  getInterfaceType() {
    return this.userService.isTJ() ? 'tribunal judiciaire' : "cour d'appel"
  }
}
