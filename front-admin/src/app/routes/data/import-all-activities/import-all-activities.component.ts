import { Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import * as FileSaver from 'file-saver';
import { BackupInterface } from '../../../interfaces/backups.interface';
import { ImportService } from '../../../services/import/import.service';
import { HumanResourceService } from '../../../services/human-resource/human-resource.service';
import { exportFileToString } from '../../../utils/file';

/**
 * Nombre de juridictions envoyées en même temps au serveur
 */
const CONCURRENCY = 2;

/**
 * Nombre maximum de noms de juridictions inconnues affichés
 */
const MAX_UNKNOWN_NAMES = 10;

type Step = 'file' | 'check' | 'run' | 'done';
type CourtStatus = 'waiting' | 'running' | 'done' | 'error';
type Filter = 'all' | 'error' | 'waiting' | 'done';

/**
 * Résultat renvoyé par l'API pour une juridiction
 */
interface ImportResult {
  created: number;
  updated: number;
  unchanged: number;
  ignored: number;
  lines: number;
}

/**
 * Une juridiction à importer et son suivi
 */
interface CourtImport {
  id: number;
  label: string;
  data: string;
  lines: number;
  status: CourtStatus;
  result: ImportResult | null;
  error: string | null;
  durationMs: number | null;
}

/**
 * Ce que le navigateur sait du fichier avant l'import
 */
interface FileAnalysis {
  fileName: string;
  fileSize: number;
  totalLines: number;
  unmatchedLines: number;
  unknownNames: string[];
  multiMatchedLines: number;
  periodStart: string | null;
  periodEnd: string | null;
}

/**
 * Import de toutes les activités : un fichier, découpé par juridiction dans le navigateur,
 * puis envoyé juridiction par juridiction à l'API (imports/import-activities).
 */
@Component({
  selector: 'aj-import-all-activities',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './import-all-activities.component.html',
  styleUrls: ['./import-all-activities.component.scss'],
})
export class ImportAllActivitiesComponent implements OnInit, OnDestroy {
  importService = inject(ImportService);
  humanResourceService = inject(HumanResourceService);

  readonly concurrency = CONCURRENCY;
  readonly stepLabels = ['Fichier', 'Vérification', 'Import', 'Récapitulatif'];

  HRBackupList: BackupInterface[] = [];
  step: Step = 'file';
  analysis: FileAnalysis | null = null;
  courts: CourtImport[] = [];
  filter: Filter = 'all';
  isAnalysing = false;
  stopRequested = false;
  startedAt: number | null = null;
  endedAt: number | null = null;
  now = Date.now();
  private timer: any = null;

  ngOnInit() {
    this.humanResourceService
      .getBackupList()
      .then((r: BackupInterface[]) => (this.HRBackupList = r));
  }

  ngOnDestroy() {
    this.stopTimer();
  }

  /**
   * Prévient l'utilisateur s'il ferme la page pendant l'import
   */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent) {
    if (this.isRunning) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  get isRunning() {
    return this.courts.some((c) => c.status === 'running');
  }

  get stepIndex() {
    return { file: 0, check: 1, run: 2, done: 3 }[this.step];
  }

  /**
   * Lecture et découpage du fichier : même règle qu'avant, une ligne va à chaque
   * juridiction dont le nom apparaît dans la ligne, et l'entête est remise en tête.
   */
  async onFileChange(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.isAnalysing = true;
    const fileToString = await exportFileToString(file);
    const splittedFile = fileToString.split('\n');
    const header = splittedFile[0];
    const matchCount = new Array(splittedFile.length).fill(0);
    const courts: CourtImport[] = [];

    this.HRBackupList.map((tj) => {
      const elem: string[] = [];
      splittedFile.forEach((line, index) => {
        if (line.includes(tj.label)) {
          elem.push(line);
          matchCount[index]++;
        }
      });

      if (elem.length > 0) {
        const lines = elem.length;
        elem.unshift(header);
        courts.push({
          id: tj.id,
          label: tj.label,
          data: elem.join('\n'),
          lines,
          status: 'waiting',
          result: null,
          error: null,
          durationMs: null,
        });
      }
    });

    this.courts = courts;
    this.analysis = this.analyse(file, splittedFile, matchCount);
    this.filter = 'all';
    this.step = 'check';
    this.isAnalysing = false;
  }

  /**
   * Statistiques affichées avant l'import (calculées dans le navigateur uniquement)
   */
  analyse(file: File, lines: string[], matchCount: number[]): FileAnalysis {
    const columns = this.splitCsvLine(lines[0] || '').map((c) =>
      c
        .replace(/ /g, '_')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase(),
    );
    const juridictionIndex = columns.indexOf('juridiction');
    const periodeIndex = columns.indexOf('periode');
    const unknownNames = new Set<string>();
    let totalLines = 0;
    let unmatchedLines = 0;
    let multiMatchedLines = 0;
    let periodMin: string | null = null;
    let periodMax: string | null = null;

    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === '') continue;
      totalLines++;
      const cells = this.splitCsvLine(lines[i]);

      if (matchCount[i] === 0) {
        unmatchedLines++;
        if (juridictionIndex !== -1 && cells[juridictionIndex]) {
          unknownNames.add(cells[juridictionIndex]);
        }
      } else if (matchCount[i] > 1) {
        multiMatchedLines++;
      }

      if (periodeIndex !== -1) {
        const periode = (cells[periodeIndex] || '').trim();
        if (periode.length >= 6) {
          const key = periode.slice(0, 4) + periode.slice(-2);
          if (periodMin === null || key < periodMin) periodMin = key;
          if (periodMax === null || key > periodMax) periodMax = key;
        }
      }
    }

    const label = (key: string | null) =>
      key ? key.slice(4, 6) + '/' + key.slice(0, 4) : null;

    return {
      fileName: file.name,
      fileSize: file.size,
      totalLines,
      unmatchedLines,
      unknownNames: [...unknownNames].sort(),
      multiMatchedLines,
      periodStart: label(periodMin),
      periodEnd: label(periodMax),
    };
  }

  splitCsvLine(line: string) {
    return line
      .replace(/\r$/, '')
      .split(',')
      .map((cell) => cell.trim().replace(/^"(.*)"$/, '$1'));
  }

  get linesToImport() {
    return this.courts.reduce((sum, c) => sum + c.lines, 0);
  }

  get unknownNamesShown() {
    return (this.analysis?.unknownNames || []).slice(0, MAX_UNKNOWN_NAMES);
  }

  get unknownNamesHidden() {
    return Math.max(
      0,
      (this.analysis?.unknownNames.length || 0) - MAX_UNKNOWN_NAMES,
    );
  }

  /**
   * Lance l'import de toutes les juridictions en attente
   */
  async onStart() {
    if (!this.courts.length) {
      return;
    }

    this.step = 'run';
    this.stopRequested = false;
    this.startedAt = Date.now();
    this.endedAt = null;
    this.startTimer();

    await this.runQueue(this.courts.filter((c) => c.status === 'waiting'));

    this.endedAt = Date.now();
    this.stopTimer();
    this.step = 'done';
    this.filter = this.counts.error ? 'error' : 'all';
  }

  /**
   * Envoie les juridictions une à une, CONCURRENCY à la fois, en attendant chaque réponse
   */
  async runQueue(items: CourtImport[]) {
    let next = 0;
    const worker = async () => {
      while (!this.stopRequested && next < items.length) {
        const court = items[next++];
        await this.importCourt(court);
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker),
    );
  }

  async importCourt(court: CourtImport) {
    court.status = 'running';
    court.error = null;
    const start = Date.now();

    try {
      const response = await this.importService.importActivities({
        file: court.data,
        backupId: court.id,
      });
      court.result =
        response && typeof response.data === 'object' ? response.data : null;
      court.status = 'done';
    } catch (error) {
      court.status = 'error';
      court.error = this.errorMessage(error);
    } finally {
      court.durationMs = Date.now() - start;
    }
  }

  errorMessage(error: any): string {
    if (error?.status === 0) {
      return 'Serveur injoignable';
    }
    const detail =
      (typeof error?.error === 'string' && error.error) ||
      error?.error?.message ||
      error?.statusText ||
      error?.message ||
      'Erreur inconnue';
    return error?.status ? `Erreur ${error.status} : ${detail}` : detail;
  }

  /**
   * Arrête l'import après les juridictions en cours
   */
  onStop() {
    this.stopRequested = true;
  }

  /**
   * Relance les juridictions en erreur et celles qui n'ont pas été envoyées
   */
  onRetryFailed() {
    this.courts
      .filter((c) => c.status === 'error')
      .forEach((c) => (c.status = 'waiting'));
    this.onStart();
  }

  onRetryOne(court: CourtImport) {
    court.status = 'waiting';
    if (this.step === 'done') {
      this.onStart();
    }
  }

  /**
   * Retour à l'étape fichier
   */
  onReset(input?: HTMLInputElement) {
    if (input) {
      input.value = '';
    }
    this.step = 'file';
    this.analysis = null;
    this.courts = [];
    this.startedAt = null;
    this.endedAt = null;
    this.stopRequested = false;
  }

  get counts() {
    const counts = {
      waiting: 0,
      running: 0,
      done: 0,
      error: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      ignored: 0,
      linesDone: 0,
    };
    this.courts.forEach((c) => {
      counts[c.status]++;
      if (c.status === 'done' || c.status === 'error') {
        counts.linesDone += c.lines;
      }
      if (c.result) {
        counts.created += c.result.created || 0;
        counts.updated += c.result.updated || 0;
        counts.unchanged += c.result.unchanged || 0;
        counts.ignored += c.result.ignored || 0;
      }
    });
    return counts;
  }

  get progress() {
    const total = this.courts.length || 1;
    return Math.round(
      ((this.counts.done + this.counts.error) / total) * 100,
    );
  }

  get currentCourts() {
    return this.courts.filter((c) => c.status === 'running');
  }

  get elapsedMs() {
    if (this.startedAt === null) return 0;
    return (this.endedAt || this.now) - this.startedAt;
  }

  /**
   * Temps restant estimé à partir de la durée moyenne des juridictions terminées
   */
  get remainingMs(): number | null {
    const finished = this.courts.filter(
      (c) => c.durationMs !== null && c.status !== 'running',
    );
    if (!finished.length) return null;
    const average =
      finished.reduce((sum, c) => sum + (c.durationMs || 0), 0) /
      finished.length;
    const left = this.counts.waiting + this.counts.running;
    return (average * left) / CONCURRENCY;
  }

  get filteredCourts() {
    if (this.filter === 'all') return this.courts;
    return this.courts.filter((c) => c.status === this.filter);
  }

  statusLabel(status: CourtStatus) {
    return {
      waiting: 'En attente',
      running: 'En cours',
      done: 'Terminé',
      error: 'Erreur',
    }[status];
  }

  formatDuration(ms: number | null) {
    if (ms === null) return '';
    const seconds = Math.round(ms / 1000);
    if (seconds < 60) {
      return ms < 10000
        ? (ms / 1000).toFixed(1).replace('.', ',') + ' s'
        : seconds + ' s';
    }
    const minutes = Math.floor(seconds / 60);
    return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
  }

  formatSize(bytes: number) {
    if (bytes < 1024 * 1024) {
      return Math.max(1, Math.round(bytes / 1024)) + ' Ko';
    }
    return (bytes / 1024 / 1024).toFixed(1).replace('.', ',') + ' Mo';
  }

  /**
   * Rapport de l'import au format CSV (séparateur ;)
   */
  onDownloadReport() {
    const escape = (value: any) => {
      const text = value === null || value === undefined ? '' : String(value);
      return /[;"\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    };
    const header = [
      'Juridiction',
      'Statut',
      'Lignes',
      'Créées',
      'Mises à jour',
      'Inchangées',
      'Ignorées',
      'Durée (s)',
      'Erreur',
    ];
    const rows = this.courts.map((c) => [
      c.label,
      this.statusLabel(c.status),
      c.lines,
      c.result?.created ?? '',
      c.result?.updated ?? '',
      c.result?.unchanged ?? '',
      c.result?.ignored ?? '',
      c.durationMs === null ? '' : (c.durationMs / 1000).toFixed(1),
      c.error || '',
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map(escape).join(';'))
      .join('\n');
    const blob = new Blob(['﻿' + csv], {
      type: 'text/csv;charset=utf-8',
    });
    FileSaver.saveAs(
      blob,
      `Rapport_import_activites_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  }

  private startTimer() {
    this.stopTimer();
    this.now = Date.now();
    this.timer = setInterval(() => (this.now = Date.now()), 1000);
  }

  private stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
