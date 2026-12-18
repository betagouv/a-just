import { Component, input, output } from '@angular/core';

/**
 * Carte de choix d'un fichier : icône, nom et détails du fichier choisi, bouton "Choisir un fichier".
 * Le champ fichier natif est masqué et vidé après chaque choix, pour pouvoir reprendre le même fichier.
 */
@Component({
  selector: 'aj-file-card',
  standalone: true,
  templateUrl: './file-card.component.html',
  styleUrls: ['./file-card.component.scss'],
})
export class FileCardComponent {
  /** Id du champ fichier, unique dans la page */
  readonly inputId = input.required<string>();
  /** Titre affiché tant qu'aucun fichier n'est choisi */
  readonly label = input<string>('Fichier à importer (.csv)');
  /** Aide affichée tant qu'aucun fichier n'est choisi */
  readonly hint = input<string>('');
  /** Types de fichiers acceptés */
  readonly accept = input<string>('.csv');
  /** Nom du fichier choisi */
  readonly fileName = input<string | null>(null);
  /** Détails du fichier choisi (taille, lignes…) */
  readonly details = input<string | null>(null);
  /** Choix de fichier bloqué (import en cours…) */
  readonly disabled = input<boolean>(false);
  /** Fichier choisi */
  readonly fileSelect = output<File>();

  onChange(fileInput: HTMLInputElement) {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) {
      this.fileSelect.emit(file);
    }
  }
}
