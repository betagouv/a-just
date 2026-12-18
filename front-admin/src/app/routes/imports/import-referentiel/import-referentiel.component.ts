import { Component, inject } from '@angular/core';
import { ImportService } from '../../../services/import/import.service';
import { ImportFlow } from '../../../libs/import-flow';
import { exportFileToString } from '../../../utils/file';
import { csvLines } from '../../../utils/csv';
import { formatSize } from '../../../utils/format';
import { FileCardComponent } from '../../../components/file-card/file-card.component';
import { ImportStepsComponent } from '../../../components/import-steps/import-steps.component';
import { ImportSummaryComponent } from '../../../components/import-summary/import-summary.component';

/**
 * Changements listés dans le rapport JSON renvoyé par l'API
 */
interface ReferentielReport {
  created: number;
  updated: number;
  deleted: number;
  persons: number;
}

/**
 * Import du référentiel (imports/import-referentiel) : remplace le référentiel actuel,
 * donc demande une confirmation sur la page avant l'envoi.
 */
@Component({
  selector: 'aj-import-referentiel',
  standalone: true,
  imports: [FileCardComponent, ImportStepsComponent, ImportSummaryComponent],
  templateUrl: './import-referentiel.component.html',
  styles: ':host { display: block; }',
})
export class ImportReferentielComponent extends ImportFlow {
  importService = inject(ImportService);

  file: File | null = null;
  lines = 0;
  confirming = false;
  /** Lien du rapport détaillé (JSON) */
  reportUrl: string | null = null;
  report: ReferentielReport | null = null;
  private content = '';

  get fileDetails() {
    if (!this.file) return null;
    return `${formatSize(this.file.size)} · ${this.lines.toLocaleString('fr-FR')} lignes`;
  }

  async onFileChange(file: File) {
    this.resetFlow();
    this.confirming = false;
    this.file = file;
    this.content = await exportFileToString(file);
    this.lines = Math.max(0, csvLines(this.content).length - 1);
    this.step = 'check';
  }

  async onConfirm() {
    if (!this.lines) return;
    this.confirming = false;
    this.reportUrl = null;
    this.report = null;

    await this.runImport(async () => {
      this.reportUrl = await this.importService.importReferentiel(this.content);
      this.report = await this.loadReport(this.reportUrl);
    });
  }

  onReset() {
    this.resetFlow();
    this.confirming = false;
    this.file = null;
    this.lines = 0;
    this.content = '';
    this.reportUrl = null;
    this.report = null;
  }

  /**
   * Lit le rapport pour en afficher les chiffres ; s'il n'est pas lisible, seul le lien reste affiché
   */
  private async loadReport(url: string): Promise<ReferentielReport | null> {
    try {
      const data = await fetch(url).then((r) => r.json());
      const changes: { type: string }[] = data?.referentiel || [];
      const count = (type: string) =>
        changes.filter((c) => c.type === type).length;
      return {
        created: count('CREATE'),
        updated: count('UPDATE'),
        deleted: count('DELETE'),
        persons: (data?.persons || []).filter(Boolean).length,
      };
    } catch (err) {
      return null;
    }
  }
}
