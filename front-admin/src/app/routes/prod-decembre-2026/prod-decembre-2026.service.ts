/**
 * TEMPORAIRE — mise en prod de décembre 2026.
 */
import { inject, Injectable } from '@angular/core';
import { ServerService } from '../../services/http-server/server.service';

@Injectable({
  providedIn: 'root',
})
export class ProdDecembre2026Service {
  serverService = inject(ServerService);

  prepare(file: string) {
    return this.serverService
      .post('prod-decembre-2026/prepare-import-effectifs', { file })
      .then((response) => response.data);
  }

  process(rows: unknown[], simulate = false, simulated: unknown[] = []) {
    return this.serverService
      .post('prod-decembre-2026/process-import-effectifs', {
        rows: JSON.stringify(rows),
        simulate,
        simulated: JSON.stringify(simulated),
      })
      .then((response) => response.data);
  }

  finalize(backupIds: number[]) {
    return this.serverService
      .post('prod-decembre-2026/finalize-import-effectifs', { backupIds })
      .then((response) => response.data);
  }
}
