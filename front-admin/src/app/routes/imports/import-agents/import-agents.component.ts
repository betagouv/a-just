import { Component, OnInit, inject } from '@angular/core';
import { BackupInterface } from '../../../interfaces/backups.interface';
import { ImportService } from '../../../services/import/import.service';
import { HumanResourceService } from '../../../services/human-resource/human-resource.service';
import { ImportFlow } from '../../../libs/import-flow';
import { exportFileToString } from '../../../utils/file';
import { csvLines, normalizeCsvHeader, splitCsvLine } from '../../../utils/csv';
import { formatSize } from '../../../utils/format';
import { FileCardComponent } from '../../../components/file-card/file-card.component';
import { ImportStepsComponent } from '../../../components/import-steps/import-steps.component';
import { ImportSummaryComponent } from '../../../components/import-summary/import-summary.component';

/**
 * Séparateur lu par l'API pour l'import des agents (imports/import-hr)
 */
const DELIMITER = ';';

/**
 * Nombre maximum de noms de nouvelles juridictions affichés
 */
const MAX_NAMES = 10;

/**
 * Ce que le navigateur sait du fichier avant l'import
 */
interface AgentsAnalysis {
  fileName: string;
  fileSize: number;
  agents: number;
  /** Colonne lue pour la juridiction (arrdt ou juridiction), null si absente */
  juridictionColumn: string | null;
  juridictions: string[];
  newJuridictions: string[];
}

/**
 * Import d'une liste d'agents sans leur ventilation (imports/import-hr), en une seule requête.
 */
@Component({
  selector: 'aj-import-agents',
  standalone: true,
  imports: [FileCardComponent, ImportStepsComponent, ImportSummaryComponent],
  templateUrl: './import-agents.component.html',
  styles: ':host { display: block; }',
})
export class ImportAgentsComponent extends ImportFlow implements OnInit {
  importService = inject(ImportService);
  humanResourceService = inject(HumanResourceService);

  HRBackupList: BackupInterface[] = [];
  analysis: AgentsAnalysis | null = null;
  private content = '';

  ngOnInit() {
    this.loadBackups();
  }

  get fileDetails() {
    if (!this.analysis) return null;
    return `${formatSize(this.analysis.fileSize)} · ${this.analysis.agents.toLocaleString('fr-FR')} agents`;
  }

  get canImport() {
    return !!this.analysis?.agents && !!this.analysis.juridictionColumn;
  }

  get newNamesShown() {
    return (this.analysis?.newJuridictions || []).slice(0, MAX_NAMES);
  }

  get newNamesHidden() {
    return Math.max(
      0,
      (this.analysis?.newJuridictions.length || 0) - MAX_NAMES,
    );
  }

  /**
   * Lecture du fichier et statistiques affichées avant l'import
   */
  async onFileChange(file: File) {
    this.resetFlow();
    this.content = await exportFileToString(file);
    const lines = csvLines(this.content);
    const columns = splitCsvLine(lines[0] || '', DELIMITER).map(
      normalizeCsvHeader,
    );
    // L'API lit "arrdt" pour les TJ et "juridiction" pour les CA
    const juridictionColumn =
      ['arrdt', 'juridiction'].find((c) => columns.includes(c)) || null;
    const juridictionIndex = juridictionColumn
      ? columns.indexOf(juridictionColumn)
      : -1;
    const juridictions = new Set<string>();

    if (juridictionIndex !== -1) {
      lines.slice(1).forEach((line) => {
        const name = splitCsvLine(line, DELIMITER)[juridictionIndex];
        if (name) juridictions.add(name);
      });
    }

    const known = new Set(this.HRBackupList.map((b) => b.label));
    this.analysis = {
      fileName: file.name,
      fileSize: file.size,
      agents: Math.max(0, lines.length - 1),
      juridictionColumn,
      juridictions: [...juridictions],
      newJuridictions: [...juridictions]
        .filter((name) => !known.has(name))
        .sort(),
    };
    this.step = 'check';
  }

  async onStart() {
    if (!this.canImport) return;
    await this.runImport(async () => {
      await this.importService.importHR({ file: this.content });
      this.loadBackups();
    });
  }

  onReset() {
    this.resetFlow();
    this.analysis = null;
    this.content = '';
  }

  private loadBackups() {
    this.humanResourceService
      .getBackupList()
      .then((r: BackupInterface[]) => (this.HRBackupList = r));
  }
}
