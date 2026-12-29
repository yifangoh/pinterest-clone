import { supabase, type Bucket } from "./supabase";

export const MAX_FILE = 50 * 1024 * 1024;
const MAX_EDGE = 1600;

export const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime";

const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

/** A problem with the chosen file, worded for the person who chose it. */
export class MediaError extends Error {}

export type PreparedMedia = {
  type: "image" | "video";
  file: Blob;
  poster: Blob | null;
  width: number;
  height: number;
  duration: number | null;
  color: string;
  previewUrl: string;
};

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new MediaError("That file couldn't be processed."))), type, quality),
  );

function draw(source: CanvasImageSource, width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Average colour, shown while the picture loads. */
function averageColor(source: CanvasImageSource) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, 8, 8);
  context.drawImage(source, 0, 0, 8, 8);
  const { data } = context.getImageData(0, 0, 8, 8);
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  return "#" + sum.map((value) => Math.round(value / 64).toString(16).padStart(2, "0")).join("");
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new MediaError("This browser can't open that image. Try a JPG, PNG or WebP."));
    image.src = url;
  });
}

function loadVideoFrame(url: string) {
  return new Promise<HTMLVideoElement>((resolve, reject) => {
    const video = document.createElement("video");
    const fail = () => {
      clearTimeout(timer);
      reject(new MediaError("This browser can't play that video. Try an MP4 (H.264)."));
    };
    const timer = setTimeout(fail, 20_000);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = fail;
    video.onloadeddata = () => {
      video.onseeked = () => {
        clearTimeout(timer);
        resolve(video);
      };
      video.currentTime = Math.min(0.5, (Number.isFinite(video.duration) ? video.duration : 1) / 2);
    };
    video.src = url;
    video.load();
  });
}

export async function prepareMedia(file: File): Promise<PreparedMedia> {
  if (!(file.type in EXTENSION)) {
    throw new MediaError("Washi takes JPG, PNG, WebP, GIF and AVIF images, and MP4, WebM and MOV videos.");
  }
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("video/")) {
      if (file.size > MAX_FILE) throw new MediaError("That video is over 50 MB. Trim or compress it and try again.");
      const video = await loadVideoFrame(url);
      const { videoWidth: width, videoHeight: height } = video;
      if (!width || !height) throw new MediaError("That file has sound but no picture.");
      return {
        type: "video",
        file,
        poster: await toBlob(draw(video, width, height, 1080), "image/jpeg", 0.82),
        width,
        height,
        duration: Number.isFinite(video.duration) ? Math.round(video.duration * 100) / 100 : null,
        color: averageColor(video),
        previewUrl: url,
      };
    }

    const image = await loadImage(url);
    const { naturalWidth: width, naturalHeight: height } = image;
    // GIFs may be animated, so they go up untouched.
    const blob = file.type === "image/gif" ? file : await toBlob(draw(image, width, height, MAX_EDGE), "image/webp", 0.86);
    if (blob.size > MAX_FILE) throw new MediaError("That image is over 50 MB. Pick a smaller one.");
    return {
      type: "image",
      file: blob,
      poster: null,
      width: Math.min(width, 20_000),
      height: Math.min(height, 20_000),
      duration: null,
      color: averageColor(image),
      previewUrl: url,
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function prepareAvatar(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 320;
    canvas
      .getContext("2d")!
      .drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
    return await toBlob(canvas, "image/webp", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Uploads into the person's own folder, which is the only place storage policies allow. */
export async function upload(bucket: Bucket, userId: string, name: string, blob: Blob) {
  // Some browsers can't encode WebP and hand back PNG, so name the file after what it really is.
  const path = `${userId}/${name}.${EXTENSION[blob.type] ?? "bin"}`;
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
  if (error) throw error;
  return path;
}

export const removeFiles = (bucket: Bucket, paths: string[]) => supabase.storage.from(bucket).remove(paths);
