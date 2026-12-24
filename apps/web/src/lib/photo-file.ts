export const PHOTO_TYPES = "image/png,image/jpeg,image/webp,image/gif";
export const MOST_PHOTO_BYTES = 5 * 1024 * 1024;

const LONGEST_SIDE = 1600;

/**
 * A smaller copy of a photo, as text. Phones make photos that are too big to send, and write in them where they were made.
 * Drawing it again takes both away.
 */
export async function shrinkPhoto(file: File) {
  const photo = await createImageBitmap(file).catch(() => {
    throw new Error("We couldn’t read that photo. Try a JPG or a PNG.");
  });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(photo.width, photo.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(photo.width * scale));
  canvas.height = Math.max(1, Math.round(photo.height * scale));
  const drawing = canvas.getContext("2d")!;
  // JPG has no see-through parts. Without this they would turn black.
  drawing.fillStyle = "white";
  drawing.fillRect(0, 0, canvas.width, canvas.height);
  drawing.drawImage(photo, 0, 0, canvas.width, canvas.height);
  photo.close();

  return canvas.toDataURL("image/jpeg", 0.85);
}

/** The chosen file as text, the way the API takes photos. */
export function readPhoto(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("We couldn’t read that photo. Try another one."));
    reader.readAsDataURL(file);
  });
}
