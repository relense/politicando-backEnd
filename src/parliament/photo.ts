/** A deputy's official portrait on parlamento.pt (a ~0.5 MB PNG). Readers get our CDN copy (src/storage/mirrorImages.ts). */
export const deputyPhotoSource = (id: number) => `https://app.parlamento.pt/webutils/getimage.aspx?id=${id}&type=deputado`;
