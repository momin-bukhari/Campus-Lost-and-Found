import { parentPort, workerData } from "node:worker_threads";
import sharp from "sharp";

const MAX_PIXELS = 32_000_000;
const MAX_SIDE = 8_192;

function supportedType(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (bytes.length < 16 || bytes.toString("ascii", 4, 8) !== "ftyp") return null;
  const end = Math.min(bytes.readUInt32BE(0), bytes.length, 256);
  for (let offset = 8; offset + 4 <= end; offset += 4) {
    if (offset !== 12 && ["heic", "heix", "hevc", "hevx", "heim", "heis"].includes(bytes.toString("ascii", offset, offset + 4))) return "heic";
  }
  return null;
}

function checkDimensions(width, height) {
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new Error("Invalid image dimensions.");
  }
}

async function decodeHeic(bytes) {
  const { default: heif } = await import("libheif-js/wasm-bundle.js");
  const decoder = new heif.HeifDecoder();
  const images = decoder.decode(bytes);
  const image = images.find(({ handle }) => heif._heif_image_handle_is_primary_image(handle)) ?? images[0];
  if (!image) throw new Error("HEIC has no decodable image.");
  const width = image.get_width();
  const height = image.get_height();
  checkDimensions(width, height);
  const pixels = new Uint8ClampedArray(width * height * 4);
  await new Promise((resolve, reject) => {
    image.display({ data: pixels, width, height }, (result) => {
      if (result) resolve();
      else reject(new Error("HEIC decoding failed."));
    });
  });
  return sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 4 } });
}

async function sanitize(bytes) {
  const type = supportedType(bytes);
  if (!type) return null;
  const input = type === "heic" ? await decodeHeic(bytes) : sharp(bytes, {
    limitInputPixels: MAX_PIXELS, failOn: "warning", autoOrient: true,
  });
  if (type !== "heic") {
    const meta = await input.metadata();
    checkDimensions(meta.width, meta.height);
    if (meta.format !== type || (meta.pages ?? 1) !== 1) throw new Error("Expected one supported image.");
  }
  const full = await input.resize({ width: 1_600, height: 1_600, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
  const thumb = await sharp(full).resize({ width: 400, height: 400, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 78 }).toBuffer();
  return { full, thumb };
}

try {
  const images = await sanitize(Buffer.from(workerData));
  parentPort.postMessage(images ? { images } : { code: "UNSUPPORTED_IMAGE" });
} catch {
  parentPort.postMessage({ code: "INVALID_IMAGE" });
}
