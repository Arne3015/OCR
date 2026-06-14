const DEFAULT_THRESHOLDS = {
  minBrightness: 78,
  maxBrightness: 242,
  minBlur: 22,
  maxMotion: 8.5,
  minPageScore: 0.58,
  stableMs: 900
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function scoreRange(value, low, good, high) {
  if (value <= low || value >= high) return 0;
  if (value === good) return 1;
  if (value < good) return (value - low) / (good - low);
  return (high - value) / (high - good);
}

function smoothScore(value, low, high) {
  return clamp((value - low) / (high - low), 0, 1);
}

function laplacianVariance(gray, width, height) {
  let sum = 0;
  let sumSquares = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const index = y * width + x;
      const laplacian =
        gray[index - width] +
        gray[index - 1] +
        gray[index + 1] +
        gray[index + width] -
        gray[index] * 4;
      sum += laplacian;
      sumSquares += laplacian * laplacian;
      count += 1;
    }
  }

  const mean = sum / Math.max(1, count);
  return Math.max(0, sumSquares / Math.max(1, count) - mean * mean);
}

function frameMotion(gray, previousGray) {
  if (!previousGray || previousGray.length !== gray.length) return null;

  let diff = 0;
  let count = 0;
  for (let i = 0; i < gray.length; i += 8) {
    diff += Math.abs(gray[i] - previousGray[i]);
    count += 1;
  }
  return diff / Math.max(1, count);
}

function makeHash(gray, width, height, cells = 16) {
  const cellWidth = width / cells;
  const cellHeight = height / cells;
  const values = [];

  for (let cellY = 0; cellY < cells; cellY += 1) {
    for (let cellX = 0; cellX < cells; cellX += 1) {
      const startX = Math.floor(cellX * cellWidth);
      const endX = Math.floor((cellX + 1) * cellWidth);
      const startY = Math.floor(cellY * cellHeight);
      const endY = Math.floor((cellY + 1) * cellHeight);
      let sum = 0;
      let count = 0;

      for (let y = startY; y < endY; y += 1) {
        for (let x = startX; x < endX; x += 1) {
          sum += gray[y * width + x];
          count += 1;
        }
      }
      values.push(sum / Math.max(1, count));
    }
  }

  const average = values.reduce((total, value) => total + value, 0) / values.length;
  return values.map((value) => (value >= average ? "1" : "0")).join("");
}

function detectPage(gray, pixels, width, height, mean, standardDeviation) {
  const threshold = clamp(Math.max(136, mean + standardDeviation * 0.12), 136, 222);
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let maskCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const grayIndex = y * width + x;
      const pixelIndex = grayIndex * 4;
      const r = pixels[pixelIndex];
      const g = pixels[pixelIndex + 1];
      const b = pixels[pixelIndex + 2];
      const saturationProxy = Math.max(r, g, b) - Math.min(r, g, b);
      const likelyPaper = gray[grayIndex] > threshold && saturationProxy < 74;

      if (likelyPaper) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
        maskCount += 1;
      }
    }
  }

  if (maskCount < width * height * 0.12) {
    return {
      visible: false,
      score: 0,
      bbox: null,
      areaRatio: 0,
      rectangularity: 0
    };
  }

  const bboxWidth = Math.max(1, maxX - minX + 1);
  const bboxHeight = Math.max(1, maxY - minY + 1);
  const bboxArea = bboxWidth * bboxHeight;
  const areaRatio = bboxArea / (width * height);
  const rectangularity = clamp(maskCount / bboxArea, 0, 1);
  const minMargin = Math.min(minX, minY, width - maxX - 1, height - maxY - 1);
  const marginRatio = minMargin / Math.min(width, height);
  const aspect = bboxWidth / bboxHeight;
  const portraitAspectScore = scoreRange(aspect, 0.48, 0.71, 0.96);
  const landscapeAspectScore = scoreRange(aspect, 1.04, 1.41, 1.92);
  const aspectScore = Math.max(portraitAspectScore, landscapeAspectScore);
  const areaScore = scoreRange(areaRatio, 0.28, 0.62, 0.94);
  const marginScore = smoothScore(marginRatio, 0.012, 0.065);
  const rectangleScore = smoothScore(rectangularity, 0.56, 0.86);
  const score = clamp(
    areaScore * 0.34 + marginScore * 0.24 + rectangleScore * 0.25 + aspectScore * 0.17,
    0,
    1
  );

  return {
    visible: score >= DEFAULT_THRESHOLDS.minPageScore,
    score,
    bbox: { x: minX, y: minY, width: bboxWidth, height: bboxHeight },
    areaRatio,
    rectangularity
  };
}

function extractGrayScale(pixels) {
  const gray = new Uint8ClampedArray(pixels.length / 4);
  let sum = 0;
  let sumSquares = 0;

  for (let i = 0, grayIndex = 0; i < pixels.length; i += 4, grayIndex += 1) {
    const value = Math.round(pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114);
    gray[grayIndex] = value;
    sum += value;
    sumSquares += value * value;
  }

  const mean = sum / gray.length;
  const standardDeviation = Math.sqrt(Math.max(0, sumSquares / gray.length - mean * mean));
  return { gray, mean, standardDeviation };
}

export function hammingDistance(a, b) {
  if (!a || !b || a.length !== b.length) return Number.POSITIVE_INFINITY;

  let distance = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) distance += 1;
  }
  return distance;
}

export function createFrameAnalyzer(canvas, thresholds = DEFAULT_THRESHOLDS) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let previousGray = null;

  return {
    thresholds,
    analyze(video) {
      const videoWidth = video.videoWidth || 1280;
      const videoHeight = video.videoHeight || 720;
      const width = 320;
      const height = Math.max(180, Math.round((videoHeight / videoWidth) * width));

      canvas.width = width;
      canvas.height = height;
      context.drawImage(video, 0, 0, width, height);

      const imageData = context.getImageData(0, 0, width, height);
      const { gray, mean, standardDeviation } = extractGrayScale(imageData.data);
      const blur = laplacianVariance(gray, width, height);
      const motion = frameMotion(gray, previousGray);
      const page = detectPage(gray, imageData.data, width, height, mean, standardDeviation);
      const hash = makeHash(gray, width, height);
      previousGray = gray;

      const brightnessOk = mean >= thresholds.minBrightness && mean <= thresholds.maxBrightness;
      const sharpOk = blur >= thresholds.minBlur;
      const stableOk = motion !== null && motion <= thresholds.maxMotion;
      const pageOk = page.score >= thresholds.minPageScore;
      const lightScore = scoreRange(mean, 45, 155, 252);
      const sharpScore = smoothScore(blur, thresholds.minBlur * 0.55, thresholds.minBlur * 2.8);
      const stableScore = motion === null ? 0 : clamp(1 - motion / (thresholds.maxMotion * 2.2), 0, 1);
      const confidence = Math.round(
        clamp(lightScore * 0.22 + sharpScore * 0.27 + stableScore * 0.2 + page.score * 0.31, 0, 1) * 100
      );

      return {
        width,
        height,
        brightness: mean,
        blur,
        motion,
        page,
        hash,
        confidence,
        checks: {
          brightness: brightnessOk,
          sharp: sharpOk,
          stable: stableOk,
          page: pageOk
        }
      };
    },
    reset() {
      previousGray = null;
    }
  };
}

export function capturePageCanvas(video, pageBox) {
  const videoWidth = video.videoWidth;
  const videoHeight = video.videoHeight;
  let sourceX = 0;
  let sourceY = 0;
  let sourceWidth = videoWidth;
  let sourceHeight = videoHeight;

  if (pageBox?.bbox) {
    const scaleX = videoWidth / pageBox.frameWidth;
    const scaleY = videoHeight / pageBox.frameHeight;
    const paddingX = pageBox.bbox.width * scaleX * 0.025;
    const paddingY = pageBox.bbox.height * scaleY * 0.025;

    sourceX = clamp(pageBox.bbox.x * scaleX - paddingX, 0, videoWidth - 1);
    sourceY = clamp(pageBox.bbox.y * scaleY - paddingY, 0, videoHeight - 1);
    sourceWidth = clamp(pageBox.bbox.width * scaleX + paddingX * 2, 1, videoWidth - sourceX);
    sourceHeight = clamp(pageBox.bbox.height * scaleY + paddingY * 2, 1, videoHeight - sourceY);
  }

  const maxSide = 1800;
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const targetWidth = Math.round(sourceWidth * scale);
  const targetHeight = Math.round(sourceHeight * scale);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  context.drawImage(video, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, targetWidth, targetHeight);

  const image = context.getImageData(0, 0, targetWidth, targetHeight);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    const contrasted = clamp((gray - 128) * 1.24 + 128, 0, 255);
    data[i] = contrasted;
    data[i + 1] = contrasted;
    data[i + 2] = contrasted;
  }
  context.putImageData(image, 0, 0);

  return canvas;
}
