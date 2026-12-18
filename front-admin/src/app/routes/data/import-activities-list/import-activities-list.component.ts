import { Component, ElementRef, ViewChild, inject, input } from '@angular/core';
import {
  AutocompleteComponent,
  AutocompleteOption,
} from '../../../components/autocomplete/autocomplete.component';
import { ActivityIssueInterface } from '../../../interfaces/activity';
import { ImportService } from '../../../services/import/import.service';
import { getMonthAndYear } from '../../../utils/dates';
import { exportFileToString } from '../../../utils/file';

type Step = 'form' | 'checking' | 'clean' | 'issues' | 'importing' | 'done';

/**
 * Import d'une liste d'activités dans une sauvegarde : vérification du fichier
 * (imports/check-data-before-import-one) puis import (imports/import-activities).
 */
@Component({
  selector: 'aj-import-activities-list',
  standalone: true,
  imports: [AutocompleteComponent],
  templateUrl: './import-activities-list.component.html',
  styleUrls: ['./import-activities-list.component.scss'],
})
export class ImportActivitiesListComponent {
  importService = inject(ImportService);

  @ViewChild('fileInput') fileInput: ElementRef<HTMLInputElement> | null = null;

  /** Sauvegardes (juridictions) proposées */
  readonly backups = input<AutocompleteOption[]>([]);

  step: Step = 'form';
  backupId: number | null = null;
  file: File | null = null;
  dataIssues: ActivityIssueInterface[] = [];
  errorMessage: string | null = null;
  doneMessage: string | null = null;

  get isBusy() {
    return this.step === 'checking' || this.step === 'importing';
  }

  get canCheck() {
    return this.backupId !== null && this.file !== null && this.step === 'form';
  }

  get backupLabel() {
    return this.backups().find((b) => b.id === this.backupId)?.label || '';
  }

  onBackupChange(option: AutocompleteOption | null) {
    this.backupId = option ? option.id : null;
    this.resetCheck();
  }

  onFileChange(input: HTMLInputElement) {
    this.file = input.files?.[0] || null;
    this.resetCheck();
  }

  formatSize(bytes: number) {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  }

  /**
   * Vérifie le fichier avant l'import
   */
  async onCheck() {
    if (!this.canCheck) return;
    const backupId = this.backupId;
    this.errorMessage = null;
    this.doneMessage = null;
    this.step = 'checking';

    try {
      const fileToString = await exportFileToString(this.file as File);
      const response: any = await this.importService.checkDataBeforeImportOne({
        file: fileToString,
        backupId,
      });
      const toWarn = response?.data?.to_warn || [];

      if (toWarn.length === 0) {
        this.step = 'clean';
      } else {
        this.dataIssues = toWarn.map((elem: any) => ({
          ...elem,
          lastPeriode: getMonthAndYear(elem.lastPeriode),
          newPeriode: getMonthAndYear(elem.newPeriode),
        }));
        this.step = 'issues';
      }
    } catch (err) {
      this.errorMessage = 'La vérification du fichier a échoué.';
      this.step = 'form';
    }
  }

  /**
   * Importe le fichier, après vérification
   */
  async onImport() {
    if (this.step !== 'clean' && this.step !== 'issues') return;
    const backupLabel = this.backupLabel;
    const fileName = this.file?.name || '';
    this.errorMessage = null;
    this.step = 'importing';

    try {
      const fileToString = await exportFileToString(this.file as File);
      await this.importService.importActivities({
        file: fileToString,
        backupId: this.backupId,
      });
      this.clearForm();
      this.doneMessage = `${fileName} a bien été importé dans ${backupLabel}.`;
      this.step = 'done';
    } catch (err) {
      this.errorMessage = "L'import a échoué.";
      this.step = this.dataIssues.length ? 'issues' : 'clean';
    }
  }

  /**
   * Abandonne l'import après la vérification
   */
  onCancel() {
    this.resetCheck();
  }

  /**
   * Repart d'un formulaire vide après un import réussi
   */
  onNewImport() {
    this.doneMessage = null;
    this.step = 'form';
  }

  private resetCheck() {
    this.dataIssues = [];
    this.errorMessage = null;
    this.doneMessage = null;
    this.step = 'form';
  }

  private clearForm() {
    this.dataIssues = [];
    this.backupId = null;
    this.file = null;
    if (this.fileInput) this.fileInput.nativeElement.value = '';
  }
}
