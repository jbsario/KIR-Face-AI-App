// Face AI running fully in the browser (no server needed).
// Detector: SSD MobileNet v1 (accurate) or Tiny Face Detector (fast).
// Recognizer: 128-number "face signature" (descriptor) per face.
import * as faceapi from '@vladmandic/face-api'

let loading = null
export const tf = faceapi.tf

export function loadModels(onStatus = () => {}) {
  if (!loading) {
    loading = (async () => {
      onStatus('Starting AI engine…')
      if (!(await tf.setBackend('webgl'))) await tf.setBackend('cpu')
      await tf.ready()
      onStatus('Downloading AI models (first time only, ~12 MB)…')
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri('/models'),
        faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
        faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
        faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
      ])
      onStatus('Warming up AI…')
      // run each model once so the first real scan is fast (compiles GPU shaders)
      const c = document.createElement('canvas'); c.width = c.height = 160
      await faceapi.detectAllFaces(c, new faceapi.SsdMobilenetv1Options())
      await faceapi.nets.faceLandmark68Net.detectLandmarks(c)
      await faceapi.nets.faceRecognitionNet.computeFaceDescriptor(c)
      onStatus('')
      return tf.getBackend()
    })().catch(e => { loading = null; throw e })
  }
  return loading
}

function options(settings = {}) {
  return settings.detector === 'tiny'
    ? new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 })
    : new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 10 })
}

/** Detect all faces + signatures in a video/img/canvas. Biggest face first. */
export async function detectFaces(input, settings) {
  const res = await faceapi.detectAllFaces(input, options(settings)).withFaceLandmarks().withFaceDescriptors()
  return res
    .map(r => ({ box: r.detection.box, score: r.detection.score, descriptor: r.descriptor }))
    .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)
}

/** Distance between two signatures: 0 = identical, < 0.5 = same person (typical). */
export const distance = (a, b) => faceapi.euclideanDistance(a, b)

/** Face crop as a small JPEG data URL (stored as the training/event photo). */
export function cropFace(source, box, margin = 0.35, size = 160) {
  const sw = source.videoWidth || source.naturalWidth || source.width
  const sh = source.videoHeight || source.naturalHeight || source.height
  const m = Math.max(box.width, box.height) * (1 + margin * 2)
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const x = Math.max(0, cx - m / 2), y = Math.max(0, cy - m / 2)
  const w = Math.min(sw - x, m), h = Math.min(sh - y, m)
  const c = document.createElement('canvas')
  c.width = size; c.height = Math.round(size * h / w)
  c.getContext('2d').drawImage(source, x, y, w, h, 0, 0, c.width, c.height)
  return c
}

export const toJpeg = (canvas, q = 0.82) => canvas.toDataURL('image/jpeg', q)

/** Sharpness (variance of Laplacian) on a 64px grayscale version of the face. */
function sharpness(canvas) {
  const s = 64, c = document.createElement('canvas')
  c.width = s; c.height = s
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(canvas, 0, 0, s, s)
  const d = ctx.getImageData(0, 0, s, s).data
  const g = new Float32Array(s * s)
  for (let i = 0; i < s * s; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]
  let sum = 0, sum2 = 0, n = 0
  for (let y = 1; y < s - 1; y++) for (let x = 1; x < s - 1; x++) {
    const i = y * s + x
    const l = g[i - s] + g[i + s] + g[i - 1] + g[i + 1] - 4 * g[i]
    sum += l; sum2 += l * l; n++
  }
  const mean = sum / n
  return sum2 / n - mean * mean
}

/** 0–1 quality: bigger, sharper and more confident faces score higher. */
export function faceQuality(face, crop) {
  const size = Math.min(1, Math.min(face.box.width, face.box.height) / 160)
  const sharp = Math.min(1, sharpness(crop) / 250)
  return Math.round((0.5 * size + 0.3 * sharp + 0.2 * face.score) * 100) / 100
}

/** Load an image file (phone photo) into an <img>. */
export function fileToImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Not an image'))
    img.src = url
  })
}

/** Phone photos can be huge: shrink to max 1280 px so detection is fast. */
export function shrink(img, max = 1280) {
  const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return c
}
