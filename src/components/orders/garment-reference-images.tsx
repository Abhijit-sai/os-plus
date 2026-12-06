"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function GarmentReferenceImages({ rowId }: { rowId: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<{ file: File; url: string }[]>([]);
  useEffect(() => () => {
    for (const image of images) URL.revokeObjectURL(image.url);
  }, [images]);

  function choose(files: File[]) {
    if (!input.current) return;
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    input.current.files = transfer.files;
    setImages(files.map((file) => ({ file, url: URL.createObjectURL(file) })));
    input.current.dispatchEvent(new Event("input", { bubbles: true }));
  }

  return (
    <section className="space-y-2" aria-label="Garment reference images">
      <input ref={input} type="file" hidden tabIndex={-1} name={`itemImages_${rowId}`} multiple
        accept="image/jpeg,image/png,image/webp,image/heic"
        onChange={(event) => {
          if (event.target.files?.length) choose([...images.map(({ file }) => file), ...event.target.files]);
        }} />
      <Button type="button" variant="outline" onClick={() => input.current?.click()}>Upload reference images</Button>
      <p className="text-xs text-muted-foreground">JPG, PNG, WebP or HEIC. Up to 8 images and 3 MB total per order.</p>
      {images.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {images.map(({ file, url }, index) => (
            <li key={url} className="w-24 space-y-1">
              <Image unoptimized src={url} alt="" width={72} height={72} className="size-[72px] rounded border object-cover" />
              <p className="truncate text-xs" title={file.name}>{file.name}</p>
              <Button type="button" variant="ghost" size="sm" className="px-1" aria-label={`Remove ${file.name}`}
                onClick={() => choose(images.filter((_, position) => position !== index).map(({ file }) => file))}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
