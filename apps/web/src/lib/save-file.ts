/** Gives the browser a file to save, made from a text that is already here. */
export function saveFile(name: string, text: string, type: string) {
  const address = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  // Some browsers only start reading it a moment later.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
