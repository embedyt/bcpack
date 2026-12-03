import { MAX_AVATAR_DATA_URL_LENGTH } from '../types/beamcall';

const VALID_AVATAR_DATA_URL_REGEX =
  /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/;

export function isValidAvatarDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_AVATAR_DATA_URL_LENGTH &&
    VALID_AVATAR_DATA_URL_REGEX.test(value)
  );
}

export function computeSquareCropBox(
  width: number,
  height: number
): { sx: number; sy: number; size: number } {
  const safeWidth = Math.max(1, Math.floor(width));
  const safeHeight = Math.max(1, Math.floor(height));
  const size = Math.min(safeWidth, safeHeight);
  const sx = Math.floor((safeWidth - size) / 2);
  const sy = Math.floor((safeHeight - size) / 2);
  return { sx, sy, size };
}

function loadImageElement(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file).then((bitmap) => ({
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    }));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode the selected image.'));
    };
    img.src = objectUrl;
  });
}

export async function compressContactAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG, or WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Image is too large. Please select an image under 15 MB.');
  }

  const decoded = await loadImageElement(file);
  try {
    const { sx, sy, size } = computeSquareCropBox(decoded.width, decoded.height);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image compression is unavailable in this browser.');
    }

    const attempts: Array<{ dim: number; mime: string; quality: number }> = [
      { dim: 128, mime: 'image/webp', quality: 0.78 },
      { dim: 128, mime: 'image/webp', quality: 0.58 },
      { dim: 128, mime: 'image/jpeg', quality: 0.74 },
      { dim: 128, mime: 'image/jpeg', quality: 0.55 },
      { dim: 96, mime: 'image/jpeg', quality: 0.52 },
      { dim: 80, mime: 'image/jpeg', quality: 0.42 },
    ];

    for (const attempt of attempts) {
      canvas.width = attempt.dim;
      canvas.height = attempt.dim;
      ctx.clearRect(0, 0, attempt.dim, attempt.dim);
      ctx.drawImage(
        decoded.source,
        sx,
        sy,
        size,
        size,
        0,
        0,
        attempt.dim,
        attempt.dim
      );
      const dataUrl = canvas.toDataURL(attempt.mime, attempt.quality);
      if (isValidAvatarDataUrl(dataUrl)) {
        return dataUrl;
      }
    }

    throw new Error('Unable to compress image to fit avatar storage limits.');
  } finally {
    decoded.cleanup();
  }
}
