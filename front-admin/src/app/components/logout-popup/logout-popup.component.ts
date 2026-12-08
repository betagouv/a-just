import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';

/**
 * Popin de confirmation de déconnexion
 */
@Component({
  selector: 'aj-logout-popup',
  standalone: true,
  templateUrl: './logout-popup.component.html',
  styleUrls: ['./logout-popup.component.scss'],
  host: {
    '(document:keydown.escape)': 'onCancel()',
    '(document:keydown)': 'trapFocus($event)',
  },
})
export class LogoutPopupComponent implements AfterViewInit, OnDestroy {
  /**
   * Confirmation de la déconnexion
   */
  @Output() confirm = new EventEmitter<void>();
  /**
   * Annulation de la déconnexion
   */
  @Output() cancel = new EventEmitter<void>();
  /**
   * Conteneur de la popin, pour piéger le focus
   */
  @ViewChild('dialog') dialog: ElementRef<HTMLElement> | undefined;
  /**
   * Bouton annuler, focus à l'ouverture
   */
  @ViewChild('cancelButton') cancelButton:
    | ElementRef<HTMLButtonElement>
    | undefined;
  /**
   * Élément qui avait le focus avant l'ouverture
   */
  private previousFocus: HTMLElement | null = null;

  ngAfterViewInit() {
    this.previousFocus = document.activeElement as HTMLElement | null;
    this.cancelButton?.nativeElement.focus();
  }

  ngOnDestroy() {
    this.previousFocus?.focus?.();
  }

  /**
   * Garde le focus clavier dans la popin (Tab / Maj+Tab)
   */
  trapFocus(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;
    const dialog = this.dialog?.nativeElement;
    if (!dialog) return;
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'),
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (!dialog.contains(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  onCancel() {
    this.cancel.emit();
  }

  onConfirm() {
    this.confirm.emit();
  }
}
