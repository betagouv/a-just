import { BreakpointObserver } from '@angular/cdk/layout';
import { computed, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject } from 'rxjs';

const SIDEBAR_EXPANDED_KEY = 'adminSidebarExpanded';

@Injectable({
  providedIn: 'root',
})
export class AppService {
  /**
   * Observable du loadeur générale
   */
  isLoading: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);

  /**
   * Ouverture du menu
   */
  private readonly wideScreen = toSignal(
    inject(BreakpointObserver).observe('(min-width: 1440px)'),
    { requireSync: true }
  );
  private readonly menuPreference = signal(this.readMenuPreference());
  readonly isMenuOpen = computed(
    () => this.menuPreference() ?? this.wideScreen().matches
  );

  setIsLoading(status: boolean) {
    this.isLoading.next(status);
  }

  toggleMenu() {
    const expanded = !this.isMenuOpen();
    this.menuPreference.set(expanded);
    try {
      localStorage.setItem(SIDEBAR_EXPANDED_KEY, String(expanded));
    } catch {
      // Si le stockage est indisponible, le choix reste valable dans cet onglet.
    }
  }

  private readMenuPreference(): boolean | null {
    try {
      const value = localStorage.getItem(SIDEBAR_EXPANDED_KEY);
      if (value === 'true') return true;
      if (value === 'false') return false;
    } catch {
      // Utiliser la largeur de l'écran lorsque le stockage est indisponible.
    }
    return null;
  }
}
