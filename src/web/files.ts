// Photos and files on their way to the server.
import { api } from './api.ts';

/** Shrink a camera photo before upload (tablet photos are often 5–12 MB). */
export async function compressImage(file: File, maxDim = 1600): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

/** Upload a photo or file. A document is kept byte for byte; a photo is made smaller first. */
export async function sendFile(f: File, asIs = false): Promise<{ attachmentId: string; filename: string }> {
  const blob = asIs ? f : await compressImage(f);
  const filename = blob === f ? f.name : f.name.replace(/\.\w+$/, '') + '.jpg';
  return { attachmentId: (await api.upload(blob, filename)).id, filename };
}

/** Upload a photo or file and put it in an anomaly's history. */
export async function addAnomalyFile(anomalyId: string, f: File) {
  await api.post(`/api/anomalies/${anomalyId}/files`, await sendFile(f));
}
