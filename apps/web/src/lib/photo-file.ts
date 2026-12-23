export const PHOTO_TYPES = "image/png,image/jpeg,image/webp,image/gif";
export const MOST_PHOTO_BYTES = 5 * 1024 * 1024;

/** The chosen file as text, the way the API takes photos. */
export function readPhoto(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("We couldn’t read that photo. Try another one."));
    reader.readAsDataURL(file);
  });
}
