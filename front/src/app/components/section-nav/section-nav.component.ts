import { Component, input, output } from '@angular/core'

export interface SectionNavItem {
  id: string
  label: string
}

@Component({
  selector: 'nav[aj-section-nav]',
  standalone: true,
  template: `
    @for (item of items(); track item.id) {
      <button
        type="button"
        [attr.aria-controls]="item.id"
        [attr.aria-current]="current() === item.id ? 'location' : null"
        (click)="sectionSelect.emit(item.id)"
      >
        {{ item.label }}
      </button>
    }
  `,
  styleUrl: './section-nav.component.scss',
})
export class SectionNavComponent {
  readonly items = input.required<readonly SectionNavItem[]>()
  readonly current = input.required<string>()
  readonly sectionSelect = output<string>()
}
