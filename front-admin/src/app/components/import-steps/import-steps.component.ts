import { Component, input } from '@angular/core';

/**
 * Étapes d'un import (Fichier, Vérification, Import, Récapitulatif…) : les étapes passées sont cochées,
 * l'étape en cours est mise en avant.
 */
@Component({
  selector: 'aj-import-steps',
  standalone: true,
  template: `
    <ol>
      @for (label of labels(); track label; let i = $index) {
        <li
          [class.done]="i < current()"
          [class.active]="i === current()"
          [attr.aria-current]="i === current() ? 'step' : null"
        >
          <span class="dot">
            @if (i < current()) {
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="3"
                aria-hidden="true"
              >
                <path d="M5 12l5 5L20 7"></path>
              </svg>
            } @else {
              {{ i + 1 }}
            }
          </span>
          <span class="label">{{ label }}</span>
        </li>
      }
    </ol>
  `,
  styleUrls: ['./import-steps.component.scss'],
})
export class ImportStepsComponent {
  /** Libellés des étapes, dans l'ordre */
  readonly labels = input<readonly string[]>([
    'Fichier',
    'Vérification',
    'Import',
    'Récapitulatif',
  ]);
  /** Index de l'étape en cours */
  readonly current = input.required<number>();
}
