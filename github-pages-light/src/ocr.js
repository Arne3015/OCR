let workerPromise = null;
let worker = null;

const workerOptions = {
  workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js",
  corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0",
  langPath: "https://tessdata.projectnaptha.com/4.0.0/",
  gzip: true
};

export async function prepareOcr(onProgress) {
  if (worker) return worker;
  if (workerPromise) return workerPromise;

  if (!window.Tesseract?.createWorker) {
    throw new Error("Tesseract.js is niet geladen.");
  }

  workerPromise = window.Tesseract
    .createWorker(["nld", "eng"], 1, {
      ...workerOptions,
      logger(message) {
        if (message?.status) {
          onProgress?.({
            status: message.status,
            progress: typeof message.progress === "number" ? message.progress : null
          });
        }
      }
    })
    .then(async (createdWorker) => {
      worker = createdWorker;
      await worker.setParameters({
        preserve_interword_spaces: "1",
        tessedit_pageseg_mode: window.Tesseract.PSM.AUTO
      });
      return worker;
    });

  return workerPromise;
}

export async function recognizePage(canvas, onProgress) {
  const ocrWorker = await prepareOcr(onProgress);
  const result = await ocrWorker.recognize(canvas);
  return {
    text: normalizeOcrText(result.data?.text || ""),
    confidence: Math.round(result.data?.confidence || 0)
  };
}

export async function stopOcr() {
  if (worker) {
    await worker.terminate();
  }
  worker = null;
  workerPromise = null;
}

function normalizeOcrText(text) {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}
