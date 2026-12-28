import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Points in a metre: PDF files measure paper in 72nds of an inch. */
const POINT = 0.0254 / 72;

export interface PdfFile {
  pages: number;
  /** Draws a page with its longer edge `most` pixels long. `metres` is the size of a pixel on paper. */
  draw(page: number, most: number): Promise<{ canvas: HTMLCanvasElement; metres: number }>;
  close(): void;
}

/** Opens a PDF file to look at its pages. Nothing in it is run. */
export async function openPdf(bytes: Uint8Array): Promise<PdfFile> {
  const helpers = new URL('pdf/', document.baseURI).href;
  const task = getDocument({ data: bytes.slice(), enableXfa: false, stopAtErrors: false, wasmUrl: `${helpers}wasm/`, standardFontDataUrl: `${helpers}standard_fonts/` });
  const doc = await task.promise;
  return {
    pages: doc.numPages,
    draw: async (n, most) => {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const scale = most / Math.max(size.width, size.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: '#fff' }).promise;
      page.cleanup();
      return { canvas, metres: POINT / scale };
    },
    close: () => void task.destroy(),
  };
}
