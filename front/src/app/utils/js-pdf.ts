/** Échelle historique de la capture. La page PDF reste calée dessus, même si la capture baisse. */
export const PDF_LAYOUT_SCALE = 1.5

/** Un côté au-delà de cette taille sature la mémoire et fige l'onglet au moment du JPEG. */
const MAX_CANVAS_EDGE = 8192
/** Environ 64 Mo de pixels RGBA : au-delà, toDataURL devient le goulot. */
const MAX_CANVAS_PIXELS = 16_000_000

/**
 * Échelle html2canvas. Reste à 1,5 pour une fiche courte.
 * Descend dès que la fiche (beaucoup de situations) dépasserait le budget canvas.
 */
export function pdfCaptureScale(cssWidth: number, cssHeight: number): number {
  const width = Math.max(1, cssWidth)
  const height = Math.max(1, cssHeight)
  const byEdge = Math.min(MAX_CANVAS_EDGE / width, MAX_CANVAS_EDGE / height)
  const byArea = Math.sqrt(MAX_CANVAS_PIXELS / (width * height))
  return Math.min(PDF_LAYOUT_SCALE, byEdge, byArea)
}

/**
 * Ajout d'un HTML à un document PDF pour les exports en PDF
 * @param doc
 * @param htmlDom
 * @returns
 */
export const addHTML = (doc: any, htmlDom: HTMLElement) => {
  return new Promise((resolve) => {
    doc.html(htmlDom, {
      callback: function () {
        resolve(true)
      },
    })
  })
}
