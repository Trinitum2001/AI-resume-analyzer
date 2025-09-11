// lib/pdf2img.ts

export interface PdfConversionResult {
  imageUrl: string;
  file: File | null;
  error?: string;
}

// Cache para evitar re-crear el worker/lib cada vez
let _pdfjsLibPromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function ensurePdfJs() {
  // Si estamos en SSR (Node), no intentes cargar PDF.js
  if (import.meta.env.SSR) {
    throw new Error("pdf2img solo debe ejecutarse en el navegador (SSR deshabilitado).");
  }

  if (_pdfjsLibPromise) return _pdfjsLibPromise;

  _pdfjsLibPromise = (async () => {
    // Carga dinámica SOLO en cliente
    const pdfjsLib = await import("pdfjs-dist");

    // Conecta el worker como ESM (funciona bien en Vite 6 + pdfjs-dist v5)
    const pdfWorker = new Worker(
      new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url),
      { type: "module" }
    );
    pdfjsLib.GlobalWorkerOptions.workerPort = pdfWorker;

    return pdfjsLib;
  })();

  return _pdfjsLibPromise;
}

export async function convertPdfToImage(file: File): Promise<PdfConversionResult> {
  try {
    if (import.meta.env.SSR) {
      return { imageUrl: "", file: null, error: "convertPdfToImage no puede ejecutarse en SSR" };
    }

    if (!file || file.type !== "application/pdf") {
      return { imageUrl: "", file: null, error: "El archivo no es PDF válido" };
    }

    const pdfjsLib = await ensurePdfJs();

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const page = await pdf.getPage(1);

    const viewport = page.getViewport({ scale: 3 });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
    if (!ctx) return { imageUrl: "", file: null, error: "No se pudo crear canvas 2D" };

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // PDF.js v5 typings piden 'canvas' además de 'canvasContext' y 'viewport'
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const blob: Blob | null = await new Promise((res) =>
      canvas.toBlob(res, "image/png", 1)
    );
    if (!blob) return { imageUrl: "", file: null, error: "No se pudo crear el blob PNG" };

    const baseName = file.name.replace(/\.pdf$/i, "");
    const imageFile = new File([blob], `${baseName}.png`, { type: "image/png" });
    return { imageUrl: URL.createObjectURL(blob), file: imageFile };
  } catch (err: any) {
    return { imageUrl: "", file: null, error: `Failed to convert PDF: ${err?.message || err}` };
  }
}
