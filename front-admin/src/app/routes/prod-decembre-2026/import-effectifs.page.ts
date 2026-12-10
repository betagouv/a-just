/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 * Supprimer ce dossier une fois la mise en production terminée.
 */
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WrapperComponent } from '../../components/wrapper/wrapper.component';
import { ProdDecembre2026Service } from './prod-decembre-2026.service';
import { spreadsheetToCsv } from './spreadsheet-to-csv';

const BATCH_SIZE = 20;

interface ImportResult {
  status: 'created' | 'moved' | 'existing' | 'error' | 'skipped';
  line: string;
  url: string | null;
}

@Component({
  standalone: true,
  imports: [WrapperComponent, RouterLink],
  templateUrl: './import-effectifs.page.html',
  styleUrls: ['./import-effectifs.page.scss'],
})
export class ImportEffectifsPage {
  private service = inject(ProdDecembre2026Service);

  running = false;
  simulation = true;
  reportIsSimulation = false;
  phase = '';
  total = 0;
  done = 0;
  ignored = 0;
  fileName = '';
  results: ImportResult[] = [];
  report = '';
  errorMessage = '';

  get percent() {
    if (!this.total) return 0;
    return Math.round((this.done / this.total) * 100);
  }

  get createdCount() {
    return this.results.filter((item) => item.status === 'created').length;
  }

  get movedCount() {
    return this.results.filter((item) => item.status === 'moved').length;
  }

  get existingCount() {
    return this.results.filter((item) => item.status === 'existing').length;
  }

  get errorCount() {
    return this.results.filter((item) => item.status === 'error').length;
  }

  get skippedCount() {
    return this.results.filter((item) => item.status === 'skipped').length;
  }

  get recentLines() {
    return this.results.slice(-8).reverse();
  }

  onSimulationChange(event: Event) {
    this.simulation = (event.target as HTMLInputElement).checked;
  }

  async onImport(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) {
      alert('Choisissez un fichier CSV ou Excel.');
      return;
    }

    this.running = true;
    this.phase = 'Lecture du fichier…';
    this.total = 0;
    this.done = 0;
    this.ignored = 0;
    this.results = [];
    this.report = '';
    this.errorMessage = '';
    this.fileName = file.name;
    const simulate = this.simulation;
    this.reportIsSimulation = simulate;

    try {
      const csv = await spreadsheetToCsv(file);
      const prepared = await this.service.prepare(csv);
      this.total = prepared.agents.length;
      this.ignored = prepared.ignored;

      if (!this.total) {
        this.phase = 'Aucune ligne dont le codejur commence par TPR.';
        return;
      }

      if (!simulate) {
        const confirmed = confirm(
          `Importer ${this.total} agent${this.total > 1 ? 's' : ''} (codejur TPR) ?\nLes agents déjà présents verront leurs contentieux disponibles déplacés vers le TPRX. Les autres seront créés.`,
        );
        if (!confirmed) {
          this.phase = 'Import annulé.';
          return;
        }
      }

      const backupIds = new Set<number>();
      const planned: unknown[] = [];
      this.phase = simulate ? 'Simulation des agents…' : 'Import des agents…';
      for (let index = 0; index < prepared.agents.length; index += BATCH_SIZE) {
        const batch = prepared.agents.slice(index, index + BATCH_SIZE);
        const response = await this.service.process(batch, simulate, planned);
        this.results.push(...response.results);
        if (simulate) planned.splice(0, planned.length, ...(response.simulated || []));
        for (const backupId of response.backupIds || []) backupIds.add(Number(backupId));
        this.done = Math.min(this.total, index + batch.length);
      }

      this.phase = 'Terminé';
      this.report = this.buildReport();
      this.downloadReport();

      if (!simulate) {
        this.phase = 'Mise à jour du cache des juridictions…';
        try {
          await this.service.finalize([...backupIds]);
          this.phase = 'Terminé';
        } catch (error) {
          this.phase = 'Terminé';
          this.errorMessage = 'Le compte-rendu est prêt, mais le cache des juridictions n’a pas pu être rafraîchi.';
        }
      }
    } catch (error) {
      this.phase = 'Interrompu';
      this.errorMessage = typeof error === 'string' ? error : 'L’import s’est interrompu.';
      if (this.results.length) {
        this.report = this.buildReport();
        this.downloadReport();
      }
    } finally {
      this.running = false;
      input.value = '';
    }
  }

  downloadReport() {
    if (!this.report) this.report = this.buildReport();
    const blob = new Blob([`\uFEFF${this.report}`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = this.reportIsSimulation
      ? 'simulation-effectifs-tpr-decembre-2026.txt'
      : 'import-effectifs-tpr-decembre-2026.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  private buildReport() {
    const when = new Date().toLocaleString('fr-FR');
    return [
      this.reportIsSimulation
        ? 'SIMULATION — aucune modification en base — effectifs TPR, mise en prod décembre 2026'
        : 'Import des effectifs TPR — mise en prod décembre 2026',
      `Fichier : ${this.fileName || '—'}`,
      `Généré le ${when}`,
      `Lignes ignorées (codejur ne commence pas par TPR) : ${this.ignored}`,
      `Agents traités : ${this.results.length} / ${this.total}`,
      `Créés${this.reportIsSimulation ? ' (prévision)' : ''} : ${this.createdCount}`,
      `Contentieux déplacés${this.reportIsSimulation ? ' (prévision)' : ''} : ${this.movedCount}`,
      `Déjà présents, sans déplacement : ${this.existingCount}`,
      `Erreurs : ${this.errorCount}`,
      `Non créés (etp_t à 0) : ${this.skippedCount}`,
      '',
      'Traitement',
      '----------',
      ...this.results.map((item) => item.line),
      '',
    ].join('\n');
  }
}
