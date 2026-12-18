import { Component, input } from '@angular/core';

/**
 * Récapitulatif de fin d'import : icône (réussi ou à vérifier), titre et texte projeté.
 * Posé dans un bloc .aj-ui avec les classes "card summary" (styles/ui.scss).
 */
@Component({
  selector: 'aj-import-summary',
  standalone: true,
  template: `
    <div class="summary-icon" [class.ok]="ok()">
      @if (ok()) {
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          aria-hidden="true"
        >
          <path d="M5 12l5 5L20 7"></path>
        </svg>
      } @else {
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path d="M12 9v4M12 17h.01"></path>
          <path
            d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"
          ></path>
        </svg>
      }
    </div>
    <div>
      <div class="progress-title">{{ heading() }}</div>
      <div class="summary-text"><ng-content></ng-content></div>
    </div>
  `,
  styles: `
    :host {
      display: flex;
    }
  `,
})
export class ImportSummaryComponent {
  /** Import réussi sans erreur */
  readonly ok = input.required<boolean>();
  /** Titre du récapitulatif */
  readonly heading = input.required<string>();
}
