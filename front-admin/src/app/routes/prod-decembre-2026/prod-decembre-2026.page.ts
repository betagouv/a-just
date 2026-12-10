/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 * Supprimer ce dossier, l'entrée de menu et les routes une fois la mise en production terminée.
 */
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WrapperComponent } from '../../components/wrapper/wrapper.component';

@Component({
  standalone: true,
  imports: [WrapperComponent, RouterLink],
  templateUrl: './prod-decembre-2026.page.html',
  styleUrls: ['./prod-decembre-2026.page.scss'],
})
export class ProdDecembre2026Page {
  title = 'Mise en prod décembre 2026';
}
