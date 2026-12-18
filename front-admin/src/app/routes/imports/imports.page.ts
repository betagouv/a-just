import { Component } from '@angular/core';
import { WrapperComponent } from '../../components/wrapper/wrapper.component';
import {
  SectionNavComponent,
  SectionNavItem,
} from '../../components/section-nav/section-nav.component';
import { ImportAgentsComponent } from './import-agents/import-agents.component';
import { ImportReferentielComponent } from './import-referentiel/import-referentiel.component';

@Component({
  standalone: true,
  imports: [
    WrapperComponent,
    SectionNavComponent,
    ImportAgentsComponent,
    ImportReferentielComponent,
  ],
  templateUrl: './imports.page.html',
})
export class ImportsPage {
  /** Sections of the page, shown one at a time through the section nav */
  readonly sections: readonly SectionNavItem[] = [
    { id: 'agents', label: "Liste d'agents" },
    { id: 'referentiel', label: 'Référentiel' },
  ];
  currentSection: string = this.sections[0].id;
}
