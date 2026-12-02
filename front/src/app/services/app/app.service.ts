import { BreakpointObserver } from '@angular/cdk/layout'
import { computed, inject, Injectable, signal } from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { BehaviorSubject } from 'rxjs'
import toastr from 'toastr'
import { AlertInterface } from '../../interfaces/alert'

const SIDEBAR_EXPANDED_KEY = 'sidebarExpanded'

/**
 * Service d'outil généraux qui concerne l'APP, chez nous ce n'est que l'alerte
 */

@Injectable({
  providedIn: 'root',
})
export class AppService {
  /**
   * Mettre à mettre en alert
   */
  alert: BehaviorSubject<AlertInterface | null> = new BehaviorSubject<AlertInterface | null>(null)
  /**
   * Cache previous URL
   */
  previousUrl: string | null = null
  /**
   * Cache current URL
   */
  currentUrl: string | null = null
  /**
   * Mettre à mettre en alert
   */
  tooltipsOpenId: BehaviorSubject<string | null> = new BehaviorSubject<string | null>(null)
  /**
   * Mettre un grand loader
   */
  appLoading: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false)
  /**
   * Main scroll position
   */
  scrollPosition = signal<number>(0)

  /**
   * Ouverture du menu
   */
  private readonly wideScreen = toSignal(inject(BreakpointObserver).observe('(min-width: 1440px)'), { requireSync: true })
  private readonly menuPreference = signal(this.readMenuPreference())
  readonly isMenuOpen = computed(() => this.menuPreference() ?? this.wideScreen().matches)

  toggleMenu() {
    const expanded = !this.isMenuOpen()
    this.menuPreference.set(expanded)
    try {
      localStorage.setItem(SIDEBAR_EXPANDED_KEY, String(expanded))
    } catch {
      // Si le stockage est indisponible, le choix reste valable dans cet onglet.
    }
  }

  private readMenuPreference(): boolean | null {
    try {
      const value = localStorage.getItem(SIDEBAR_EXPANDED_KEY)
      if (value === 'true') return true
      if (value === 'false') return false
    } catch {
      // Utiliser la largeur de l'écran lorsque le stockage est indisponible.
    }
    return null
  }

  constructor() {
    this.initToastrConfig()
  }

  initToastrConfig() {
    toastr.options = {
      closeButton: false,
      debug: false,
      newestOnTop: false,
      progressBar: false,
      positionClass: 'toast-top-center',
      preventDuplicates: false,
      onclick: undefined,
      showDuration: 300,
      hideDuration: 2000,
      timeOut: 1000,
      extendedTimeOut: 1000,
      showEasing: 'swing',
      hideEasing: 'linear',
      showMethod: 'fadeIn',
      hideMethod: 'fadeOut',
    }
  }

  notification(message: string) {
    toastr.warning(message)
  }
}
