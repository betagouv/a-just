import { Component, input, output } from '@angular/core'

export interface SectionNavItem {
  id: string
  label: string
  count?: number
}

@Component({
  selector: '[aj-section-nav]',
  standalone: true,
  template: `
    @for (item of items(); track item.id) {
      @let selected = current() === item.id;
      <button
        type="button"
        [class.selected]="selected"
        [attr.aria-controls]="panelId() ?? item.id"
        [attr.aria-current]="!panelId() && selected ? 'location' : null"
        [attr.aria-pressed]="panelId() ? selected : null"
        (click)="sectionSelect.emit(item.id)"
      >
        {{ item.label }}
        @if (item.count !== undefined) {
          <span class="count">{{ item.count }}</span>
        }
      </button>
    }
  `,
  styleUrl: './section-nav.component.scss',
})
export class SectionNavComponent {
  readonly items = input.required<readonly SectionNavItem[]>()
  readonly current = input.required<string>()
  /** Shared results panel when the buttons select a filter. */
  readonly panelId = input<string>()
  readonly sectionSelect = output<string>()
}
