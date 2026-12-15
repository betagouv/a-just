import { ApplicationRef, NgZone } from '@angular/core'
import { filter, firstValueFrom, take } from 'rxjs'

/** Plafond : un timer ou une requête encore dans la zone ne doit pas bloquer l'export. */
const STABLE_WAIT_MS = 1500

/**
 * Attend la fin du cycle Angular et le prochain repaint (layout appliqué).
 * Utile avant html2canvas ou toute capture DOM.
 */
export async function waitForViewReady(appRef: ApplicationRef, ngZone: NgZone): Promise<void> {
  appRef.tick()

  let timeoutId = 0
  const timeout = new Promise<void>((resolve) => {
    ngZone.runOutsideAngular(() => {
      timeoutId = window.setTimeout(resolve, STABLE_WAIT_MS)
    })
  })

  try {
    await Promise.race([
      firstValueFrom(appRef.isStable.pipe(filter((stable) => stable), take(1))).then(() => undefined),
      timeout,
    ])
  } finally {
    window.clearTimeout(timeoutId)
  }

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}
