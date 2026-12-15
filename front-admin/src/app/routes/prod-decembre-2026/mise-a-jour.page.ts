/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 * Écran prévu pour la mise à jour des effectifs. L'import est traité en premier.
 */
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WrapperComponent } from '../../components/wrapper/wrapper.component';

@Component({
  standalone: true,
  imports: [WrapperComponent, RouterLink],
  templateUrl: './mise-a-jour.page.html',
  styleUrls: ['./prod-decembre-2026.page.scss'],
})
export class MiseAJourEffectifsPage {}
