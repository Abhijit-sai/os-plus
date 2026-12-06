const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/heic"]);

export function orderReferenceImages(data: FormData, rowId: string) {
  return data.getAll("itemImages_" + rowId).filter((entry): entry is File =>
    typeof entry !== "string" && entry.size > 0);
}

export function referenceImagesError(images: File[]) {
  if (images.length > 8 || images.reduce((sum, file) => sum + file.size, 0) > 3 * 1024 * 1024) {
    return "Use up to 8 reference images and 3 MB total per order.";
  }
  if (images.some((image) => !imageTypes.has(image.type))) {
    return "Choose a JPG, PNG, WebP or HEIC reference image.";
  }
  return null;
}
