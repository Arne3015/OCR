import { buildDocxBlob, buildMarkdown, buildPlainText, downloadBlob, downloadTextFile, exportName } from "./exporters.js";
import { capturePageCanvas, createFrameAnalyzer, hammingDistance } from "./quality.js";
import { prepareOcr, recognizePage, stopOcr } from "./ocr.js";

const storageKey = "cursus-naar-lichte-tekst:v1";
const els = {
  startButton: document.querySelector("#startButton"),
  stopButton: document.querySelector("#stopButton"),
  textButton: document.querySelector("#textButton"),
  exportButton: document.querySelector("#exportButton"),
  copyButton: document.querySelector("#copyButton"),
  clearButton: document.querySelector("#clearButton"),
  downloadTxt: document.querySelector("#downloadTxt"),
  downloadMd: document.querySelector("#downloadMd"),
  downloadDocx: document.querySelector("#downloadDocx"),
  mainInstruction: document.querySelector("#mainInstruction"),
  subInstruction: document.querySelector("#subInstruction"),
  scannerView: document.querySelector("#scannerView"),
  textView: document.querySelector("#textView"),
  exportPanel: document.querySelector("#exportPanel"),
  pagesList: document.querySelector("#pagesList"),
  emptyTextState: document.querySelector("#emptyTextState"),
  courseTitle: document.querySelector("#courseTitle"),
  video: document.querySelector("#cameraVideo"),
  canvas: document.querySelector("#analysisCanvas"),
  lightMetric: document.querySelector("#lightMetric"),
  sharpMetric: document.querySelector("#sharpMetric"),
  stableMetric: document.querySelector("#stableMetric"),
  pageMetric: document.querySelector("#pageMetric"),
  qualityFill: document.querySelector("#qualityFill"),
  scanPulse: document.querySelector("#scanPulse")
};

const analyzer = createFrameAnalyzer(els.canvas);
const state = {
  stream: null,
  running: false,
  ocrBusy: false,
  awaitingNextPage: false,
  stableSince: null,
  changedSince: null,
  lastFrameAt: 0,
  lastHash: "",
  lastAnalysis: null,
  rescanIndex: null,
  pages: [],
  title: "",
  mode: "scan"
};

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
    state.pages = Array.isArray(saved.pages) ? saved.pages : [];
    state.title = saved.title || "";
    els.courseTitle.value = state.title;
  } catch {
    state.pages = [];
  }
}

function saveState() {
  localStorage.setItem(
    storageKey,
    JSON.stringify({
      title: state.title,
      pages: state.pages
    })
  );
}

function setInstruction(main, sub = pageCountText()) {
  els.mainInstruction.textContent = main;
  els.subInstruction.textContent = sub;
}

function pageCountText() {
  return `Pagina's gescand: ${state.pages.length}`;
}

function setMode(mode) {
  state.mode = mode;
  els.scannerView.hidden = mode !== "scan";
  els.textView.hidden = mode !== "text";
  els.exportPanel.hidden = mode !== "export";
  els.textButton.textContent = mode === "text" ? "Scanner" : "Bekijk tekst";
  if (mode === "text") renderPages();
}

function formatMetric(value) {
  return Number.isFinite(value) ? `${Math.round(value)}%` : "--";
}

function updateMeters(analysis) {
  const lightScore = Math.round(Math.max(0, Math.min(100, ((analysis.brightness - 45) / 175) * 100)));
  const sharpScore = Math.round(Math.max(0, Math.min(100, (analysis.blur / 70) * 100)));
  const stableScore =
    analysis.motion === null ? 0 : Math.round(Math.max(0, Math.min(100, 100 - (analysis.motion / 18) * 100)));
  const pageScore = Math.round(analysis.page.score * 100);

  els.lightMetric.textContent = formatMetric(lightScore);
  els.sharpMetric.textContent = formatMetric(sharpScore);
  els.stableMetric.textContent = formatMetric(stableScore);
  els.pageMetric.textContent = formatMetric(pageScore);
  els.qualityFill.style.width = `${analysis.confidence}%`;
}

function getBlockingInstruction(analysis) {
  if (!analysis.checks.brightness && analysis.brightness < analyzer.thresholds.minBrightness) return "Te donker";
  if (!analysis.checks.brightness && analysis.brightness > analyzer.thresholds.maxBrightness) return "Te fel licht";
  if (!analysis.checks.page) return "Pagina niet volledig zichtbaar";
  if (!analysis.checks.sharp) return "Beeld niet scherp genoeg";
  if (!analysis.checks.stable) return "Houd de camera stil";
  return "";
}

function shouldScan(analysis) {
  return analysis.checks.brightness && analysis.checks.page && analysis.checks.sharp && analysis.checks.stable;
}

function createPageShell(analysis, replacingIndex = null) {
  const number = replacingIndex === null ? state.pages.length + 1 : replacingIndex + 1;
  const page = {
    id: crypto.randomUUID(),
    number,
    chapter: state.pages[replacingIndex]?.chapter || "",
    text: "",
    status: "processing",
    ocrConfidence: null,
    scanConfidence: analysis.confidence,
    createdAt: new Date().toISOString()
  };

  if (replacingIndex === null) {
    state.pages.push(page);
  } else {
    state.pages.splice(replacingIndex, 1, page);
  }
  renumberPages();
  saveState();
  renderPages();
  return page;
}

function renumberPages() {
  state.pages.forEach((page, index) => {
    page.number = index + 1;
  });
}

async function runAutoScan(analysis) {
  if (state.ocrBusy) return;

  const duplicateDistance = hammingDistance(analysis.hash, state.lastHash);
  if (duplicateDistance < 28 && state.lastHash) {
    state.awaitingNextPage = true;
    state.stableSince = null;
    setInstruction("Pagina gescand, ga naar de volgende pagina");
    return;
  }

  state.ocrBusy = true;
  state.awaitingNextPage = true;
  state.lastHash = analysis.hash;
  els.scanPulse.classList.add("active");
  setInstruction("Bezig met scannen", `OCR start voor pagina ${state.rescanIndex === null ? state.pages.length + 1 : state.rescanIndex + 1}`);

  const pageBox = analysis.page.bbox
    ? { bbox: analysis.page.bbox, frameWidth: analysis.width, frameHeight: analysis.height }
    : null;
  const scanCanvas = capturePageCanvas(els.video, pageBox);
  const targetIndex = state.rescanIndex;
  const page = createPageShell(analysis, targetIndex);
  state.rescanIndex = null;

  try {
    const result = await recognizePage(scanCanvas, (progress) => {
      if (progress.progress !== null) {
        const percent = Math.round(progress.progress * 100);
        setInstruction("Bezig met OCR", `Pagina ${page.number}: ${percent}%`);
      }
    });

    page.text = result.text;
    page.ocrConfidence = result.confidence;
    page.status = result.confidence < 58 || result.text.length < 20 ? "low-confidence" : "done";
    saveState();
    renderPages();

    if (page.status === "low-confidence") {
      setInstruction("OCR-confidence laag, scan deze pagina opnieuw", `Pagina ${page.number} confidence: ${page.ocrConfidence}%`);
    } else {
      setInstruction("Pagina gescand, ga naar de volgende pagina", `Pagina ${page.number} confidence: ${page.ocrConfidence}%`);
    }
  } catch (error) {
    page.status = "error";
    page.text = "";
    page.ocrConfidence = 0;
    page.error = error.message;
    saveState();
    renderPages();
    setInstruction("OCR kon niet worden uitgevoerd", "Controleer de lokale OCR-bestanden en probeer opnieuw.");
  } finally {
    state.ocrBusy = false;
    state.stableSince = null;
    els.scanPulse.classList.remove("active");
  }
}

function handleAwaitingNextPage(analysis, now) {
  const distance = hammingDistance(analysis.hash, state.lastHash);
  const changed = distance > 42;

  if (changed && analysis.checks.page) {
    state.changedSince ||= now;
    if (now - state.changedSince > 750) {
      state.awaitingNextPage = false;
      state.changedSince = null;
      state.stableSince = null;
      setInstruction("Nieuwe pagina gevonden. Houd de camera stil");
      return false;
    }
    setInstruction("Nieuwe pagina bijna klaar", "Houd de camera stil");
    return true;
  }

  state.changedSince = null;
  setInstruction("Pagina gescand, ga naar de volgende pagina");
  return true;
}

function scanLoop(timestamp) {
  if (!state.running) return;

  requestAnimationFrame(scanLoop);
  if (timestamp - state.lastFrameAt < 220 || els.video.readyState < 2) return;
  state.lastFrameAt = timestamp;

  const analysis = analyzer.analyze(els.video);
  state.lastAnalysis = analysis;
  updateMeters(analysis);

  if (state.ocrBusy) return;
  if (state.awaitingNextPage && handleAwaitingNextPage(analysis, timestamp)) return;

  const blockedBy = getBlockingInstruction(analysis);
  if (!shouldScan(analysis)) {
    state.stableSince = null;
    setInstruction(blockedBy, pageCountText());
    return;
  }

  state.stableSince ||= timestamp;
  const stableFor = timestamp - state.stableSince;
  if (stableFor < analyzer.thresholds.stableMs) {
    setInstruction("Houd de camera stil", `Automatische scan over ${Math.ceil((analyzer.thresholds.stableMs - stableFor) / 100) / 10}s`);
    return;
  }

  runAutoScan(analysis);
}

async function startCamera() {
  if (state.running) return;

  setMode("scan");
  setInstruction("Camera starten");

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    });

    state.stream = stream;
    els.video.srcObject = stream;
    await els.video.play();
    state.running = true;
    state.awaitingNextPage = false;
    state.stableSince = null;
    analyzer.reset();
    els.startButton.disabled = true;
    els.stopButton.disabled = false;
    setInstruction("Houd de pagina volledig in beeld");
    prepareOcr((progress) => {
      if (!state.ocrBusy && progress.progress !== null) {
        setInstruction("OCR voorbereiden", `${Math.round(progress.progress * 100)}%`);
      }
    }).catch(() => {
      setInstruction("OCR voorbereiden mislukt", "Scannen kan starten; OCR toont een fout als bestanden ontbreken.");
    });
    requestAnimationFrame(scanLoop);
  } catch (error) {
    setInstruction("Camera niet beschikbaar", "Geef cameratoegang en probeer opnieuw.");
    els.startButton.disabled = false;
    els.stopButton.disabled = true;
  }
}

function stopCamera() {
  state.running = false;
  state.awaitingNextPage = false;
  state.stableSince = null;
  state.changedSince = null;
  if (state.stream) {
    state.stream.getTracks().forEach((track) => track.stop());
  }
  state.stream = null;
  els.video.srcObject = null;
  els.startButton.disabled = false;
  els.stopButton.disabled = true;
  setInstruction("Scanner gestopt", pageCountText());
}

function renderPages() {
  els.emptyTextState.hidden = state.pages.length > 0;
  els.pagesList.replaceChildren();

  state.pages.forEach((page, index) => {
    const article = document.createElement("article");
    article.className = `page-item ${page.status}`;

    const header = document.createElement("div");
    header.className = "page-header";
    header.innerHTML = `
      <div>
        <strong>Pagina ${index + 1}</strong>
        <span>Scan ${page.scanConfidence ?? 0}% · OCR ${page.ocrConfidence ?? "--"}%</span>
      </div>
    `;

    const actions = document.createElement("div");
    actions.className = "page-actions";

    const rescan = document.createElement("button");
    rescan.type = "button";
    rescan.textContent = "Opnieuw";
    rescan.addEventListener("click", () => startRescan(index));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Verwijder";
    remove.addEventListener("click", () => {
      state.pages.splice(index, 1);
      renumberPages();
      saveState();
      renderPages();
      setInstruction("Pagina verwijderd", pageCountText());
    });

    actions.append(rescan, remove);
    header.append(actions);

    const chapterLabel = document.createElement("label");
    chapterLabel.textContent = "Hoofdstuktitel";
    const chapter = document.createElement("input");
    chapter.type = "text";
    chapter.value = page.chapter || "";
    chapter.placeholder = "Optioneel";
    chapter.addEventListener("input", () => {
      page.chapter = chapter.value;
      saveState();
    });
    chapterLabel.append(chapter);

    const text = document.createElement("textarea");
    text.value = page.status === "processing" ? "OCR loopt..." : page.text || "";
    text.rows = 9;
    text.disabled = page.status === "processing";
    text.addEventListener("input", () => {
      page.text = text.value;
      page.status = "edited";
      saveState();
    });

    if (page.status === "low-confidence") {
      const warning = document.createElement("p");
      warning.className = "page-warning";
      warning.textContent = "OCR-confidence laag. Controleer de tekst of scan opnieuw.";
      article.append(header, warning, chapterLabel, text);
    } else if (page.status === "error") {
      const warning = document.createElement("p");
      warning.className = "page-warning";
      warning.textContent = page.error || "OCR-fout. Scan deze pagina opnieuw.";
      article.append(header, warning, chapterLabel, text);
    } else {
      article.append(header, chapterLabel, text);
    }

    els.pagesList.append(article);
  });
}

function startRescan(index) {
  state.rescanIndex = index;
  state.awaitingNextPage = false;
  state.lastHash = "";
  setMode("scan");
  setInstruction(`Scan pagina ${index + 1} opnieuw`, "Houd de pagina volledig in beeld");
  if (!state.running) startCamera();
}

function exportCurrent(format) {
  const title = state.title;
  if (format === "txt") {
    downloadTextFile(exportName(title, "txt"), buildPlainText(state.pages, title), "text/plain;charset=utf-8");
  }
  if (format === "md") {
    downloadTextFile(exportName(title, "md"), buildMarkdown(state.pages, title), "text/markdown;charset=utf-8");
  }
  if (format === "docx") {
    downloadBlob(exportName(title, "docx"), buildDocxBlob(state.pages, title));
  }
}

els.startButton.addEventListener("click", startCamera);
els.stopButton.addEventListener("click", stopCamera);
els.textButton.addEventListener("click", () => setMode(state.mode === "text" ? "scan" : "text"));
els.exportButton.addEventListener("click", () => setMode(state.mode === "export" ? "scan" : "export"));
els.downloadTxt.addEventListener("click", () => exportCurrent("txt"));
els.downloadMd.addEventListener("click", () => exportCurrent("md"));
els.downloadDocx.addEventListener("click", () => exportCurrent("docx"));
els.copyButton.addEventListener("click", async () => {
  await navigator.clipboard.writeText(buildPlainText(state.pages, state.title));
  setInstruction("Tekst gekopieerd", pageCountText());
});
els.clearButton.addEventListener("click", () => {
  state.pages = [];
  state.lastHash = "";
  saveState();
  renderPages();
  setInstruction("Tekst gewist", pageCountText());
});
els.courseTitle.addEventListener("input", () => {
  state.title = els.courseTitle.value;
  saveState();
});

window.addEventListener("pagehide", () => {
  stopCamera();
  stopOcr().catch(() => {});
});

loadState();
renderPages();
setInstruction("Tik op Start scannen.");
