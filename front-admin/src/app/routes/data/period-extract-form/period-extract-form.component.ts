import { Component, input, output } from '@angular/core';
import {
  AutocompleteComponent,
  AutocompleteOption,
} from '../../../components/autocomplete/autocomplete.component';
import { DateSelectComponent } from '../../../components/date-select/date-select.component';

/**
 * Message affiché sous le formulaire après un téléchargement
 */
export interface PeriodExtractMessage {
  type: 'info' | 'error';
  text: string;
}

/**
 * Valeurs envoyées au parent : la juridiction et les mois de début et de fin (1er du mois, heure locale)
 */
export interface PeriodExtractValue {
  backupId: number;
  monthStart: Date;
  monthStop: Date;
}

/**
 * Formulaire juridiction + période, partagé par l'extracteur de données et le comparatif
 */
@Component({
  selector: 'aj-period-extract-form',
  standalone: true,
  imports: [AutocompleteComponent, DateSelectComponent],
  templateUrl: './period-extract-form.component.html',
  styleUrls: ['./period-extract-form.component.scss'],
})
export class PeriodExtractFormComponent {
  /** Titre de la section */
  readonly heading = input.required<string>();
  /** Texte d'aide sous le titre */
  readonly description = input<string>('');
  /** Préfixe des id HTML, unique par instance */
  readonly idPrefix = input.required<string>();
  /** Juridictions proposées */
  readonly juridictions = input<AutocompleteOption[]>([]);
  /** Téléchargement en cours */
  readonly loading = input<boolean>(false);
  /** Résultat du dernier téléchargement */
  readonly message = input<PeriodExtractMessage | null>(null);
  /** Demande de téléchargement */
  readonly download = output<PeriodExtractValue>();

  backupId: number | null = null;
  monthStart: Date | null = null;
  monthStop: Date | null = null;

  get canSubmit() {
    return (
      this.backupId !== null &&
      this.monthStart !== null &&
      this.monthStop !== null &&
      !this.loading()
    );
  }

  onJuridictionChange(option: AutocompleteOption | null) {
    this.backupId = option ? option.id : null;
  }

  onStartChange(date: Date | null) {
    this.monthStart = date;
    if (date && this.monthStop && this.monthStop < date) {
      this.monthStop = null;
    }
  }

  onStopChange(date: Date | null) {
    this.monthStop = date;
    if (date && this.monthStart && this.monthStart > date) {
      this.monthStart = null;
    }
  }

  onSubmit() {
    if (!this.canSubmit) return;
    this.download.emit({
      backupId: this.backupId as number,
      monthStart: this.monthStart as Date,
      monthStop: this.monthStop as Date,
    });
  }
}
