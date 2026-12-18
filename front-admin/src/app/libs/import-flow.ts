import { Directive, HostListener, OnDestroy } from '@angular/core';
import { formatDuration } from '../utils/format';

export type ImportStep = 'file' | 'check' | 'run' | 'done';

const STEP_INDEX: Record<ImportStep, number> = {
  file: 0,
  check: 1,
  run: 2,
  done: 3,
};

/**
 * Base des imports en une seule requête (Fichier, Vérification, Import, Récapitulatif) :
 * étape en cours, chronomètre et avertissement si la page est fermée pendant l'envoi.
 */
@Directive()
export abstract class ImportFlow implements OnDestroy {
  readonly formatDuration = formatDuration;

  step: ImportStep = 'file';
  /** Message d'erreur de l'API si l'import a échoué */
  errorMessage: string | null = null;
  startedAt: number | null = null;
  endedAt: number | null = null;
  now = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;

  get stepIndex() {
    return STEP_INDEX[this.step];
  }

  get elapsedMs() {
    if (this.startedAt === null) return 0;
    return (this.endedAt || this.now) - this.startedAt;
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent) {
    if (this.step === 'run') {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  ngOnDestroy() {
    this.stopTimer();
  }

  /**
   * Envoie l'import, chronomètre l'envoi puis passe au récapitulatif, en succès comme en erreur
   */
  protected async runImport(send: () => Promise<void>) {
    this.step = 'run';
    this.errorMessage = null;
    this.startedAt = Date.now();
    this.endedAt = null;
    this.now = this.startedAt;
    this.timer = setInterval(() => (this.now = Date.now()), 1000);

    try {
      await send();
    } catch (err) {
      this.errorMessage =
        typeof err === 'string' && err ? err : "L'import a échoué.";
    }

    this.endedAt = Date.now();
    this.stopTimer();
    this.step = 'done';
  }

  /**
   * Retour au choix du fichier
   */
  protected resetFlow() {
    this.stopTimer();
    this.step = 'file';
    this.errorMessage = null;
    this.startedAt = null;
    this.endedAt = null;
  }

  private stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
