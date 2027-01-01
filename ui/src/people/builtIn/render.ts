/** The side of the largest copy the server keeps of a picture. */
const SIDE = 256;

/** A built-in picture as a file the server takes: a square PNG, drawn by the browser itself. */
export async function renderBuiltIn(url: string): Promise<Blob> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = SIDE;
  canvas.height = SIDE;
  const context = canvas.getContext("2d");
  context?.drawImage(image, 0, 0, SIDE, SIDE);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (context === null || blob === null) {
    throw new Error("the picture could not be drawn");
  }
  return blob;
}
