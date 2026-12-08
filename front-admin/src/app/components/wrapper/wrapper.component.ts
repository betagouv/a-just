import {
  Component,
  computed,
  effect,
  inject,
  Input,
  OnDestroy,
  OnInit,
  signal,
  TemplateRef,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MainClass } from '../../libs/main-class';
import { AuthService } from '../../services/auth/auth.service';
import { CommonModule } from '@angular/common';
import { UserService } from '../../services/user/user.service';
import { AppService } from '../../services/app/app.service';
import { USER_ROLE_SUPER_ADMIN } from '../../constants/roles';
import { LogoutPopupComponent } from '../logout-popup/logout-popup.component';

type MenuItem = {
  label: string;
  path: string;
  icon: string;
  isSuperAdmin: boolean;
};

const MENU: MenuItem[] = [
  {
    label: 'Utilisateurs',
    path: 'users',
    icon: 'ri-user-line',
    isSuperAdmin: false,
  },
  {
    label: 'Temps moyens de référentiel',
    path: 'backup-options',
    icon: 'ri-time-line',
    isSuperAdmin: false,
  },
  {
    label: 'Référentiel',
    path: 'referentiel',
    icon: 'ri-list-check-3',
    isSuperAdmin: false,
  },
  {
    label: 'Imports',
    path: 'imports',
    icon: 'ri-upload-2-line',
    isSuperAdmin: true,
  },
  {
    label: 'Notifications',
    path: 'news',
    icon: 'ri-notification-3-line',
    isSuperAdmin: false,
  },
  {
    label: 'Avis',
    path: 'avis',
    icon: 'ri-feedback-line',
    isSuperAdmin: false,
  },
  {
    label: 'Juridictions',
    path: 'juridictions',
    icon: 'ri-bank-line',
    isSuperAdmin: false,
  },
  {
    label: 'Yaml tools',
    path: 'yaml-tools',
    icon: 'ri-code-s-slash-line',
    isSuperAdmin: false,
  },
  {
    label: 'Data',
    path: 'data',
    icon: 'ri-database-2-line',
    isSuperAdmin: false,
  },
  {
    label: 'Groupes de juridictions',
    path: 'groups',
    icon: 'ri-community-line',
    isSuperAdmin: false,
  },
];

@Component({
  selector: 'aj-wrapper',
  standalone: true,
  imports: [CommonModule, RouterLink, LogoutPopupComponent],
  templateUrl: './wrapper.component.html',
  styleUrls: ['./wrapper.component.scss'],
  host: { '(document:keydown.escape)': 'onSidebarEscape($event)' },
})
export class WrapperComponent extends MainClass implements OnInit, OnDestroy {
  authService = inject(AuthService);
  router = inject(Router);
  userService = inject(UserService);
  appService = inject(AppService);
  @Input() actionTemplate: TemplateRef<any> | undefined;
  @Input() title: string = '';
  /**
   * Menu de gauche
   */
  menu = signal<MenuItem[]>([]);
  readonly isPeeking = signal(false);
  readonly logoutPopin = signal(false);
  readonly sidebarExpanded = computed(
    () => this.appService.isMenuOpen() || this.isPeeking()
  );
  private peekTimer?: ReturnType<typeof setTimeout>;
  private peekFocusOrigin?: HTMLElement;
  private restoringSidebarFocus = false;

  constructor() {
    super();

    effect(() => {
      this.appService.isMenuOpen();
      this.dismissPeek();
    });
  }

  ngOnInit() {
    this.userService.user.subscribe((user) => {
      if (user) {
        this.menu.set(
          user.role === USER_ROLE_SUPER_ADMIN
            ? [...MENU]
            : MENU.filter((item) => !item.isSuperAdmin)
        );
      }
    });
  }

  ngOnDestroy() {
    clearTimeout(this.peekTimer);
  }

  /**
   * Retourne si un url est le même que celui de la page actuelle
   */
  isSelected(item: { path: string }) {
    return item.path === this.router.url.split(/[/?#]/)[1];
  }

  onSelect() {
    this.dismissPeek();
  }

  /**
   * Ouvre la popin de confirmation de déconnexion
   */
  openLogoutPopin() {
    this.dismissPeek();
    this.logoutPopin.set(true);
  }

  onDisconnect() {
    this.logoutPopin.set(false);
    this.authService.onLogout().then(() => {
      this.router.navigate(['/']);
    });
  }

  toggleSidebar() {
    this.appService.toggleMenu();
  }

  onSidebarEnter(event: PointerEvent) {
    if (event.pointerType === 'touch' || this.appService.isMenuOpen()) return;
    clearTimeout(this.peekTimer);
    this.peekTimer = setTimeout(() => this.isPeeking.set(true), 300);
  }

  onSidebarLeave(event: PointerEvent) {
    clearTimeout(this.peekTimer);
    const surface = event.currentTarget as HTMLElement;
    if (!surface.querySelector(':focus-visible')) this.dismissPeek();
  }

  onSidebarFocus(event: FocusEvent) {
    const target = event.target as HTMLElement;
    if (
      this.appService.isMenuOpen() ||
      this.restoringSidebarFocus ||
      !target.matches(':focus-visible')
    )
      return;
    if (!this.isPeeking()) this.peekFocusOrigin = target;
    this.isPeeking.set(true);
  }

  onSidebarBlur(event: FocusEvent) {
    if (
      !(event.currentTarget as HTMLElement).contains(
        event.relatedTarget as Node | null
      )
    ) {
      this.dismissPeek();
    }
  }

  onSidebarEscape(event: Event) {
    if (!this.isPeeking() || !(event.target instanceof Element)) return;
    const focusOrigin = this.peekFocusOrigin;
    this.dismissPeek();
    if (focusOrigin) this.restoreSidebarFocus(focusOrigin);
  }

  private restoreSidebarFocus(element: HTMLElement) {
    this.restoringSidebarFocus = true;
    element.focus({ preventScroll: true });
    this.restoringSidebarFocus = false;
  }

  private dismissPeek() {
    clearTimeout(this.peekTimer);
    this.peekFocusOrigin = undefined;
    this.isPeeking.set(false);
  }
}
