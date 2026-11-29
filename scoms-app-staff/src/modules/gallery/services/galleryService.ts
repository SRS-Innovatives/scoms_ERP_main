import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** GET /gallery/albums — the cover is a signed link, never an inline image. */
export interface Album {
  id: string;
  title: string;
  description: string | null;
  category: string;
  createdAt: string;
  photoCount: number;
  coverImage: string | null;
  createdBy: { firstName: string; lastName: string } | null;
}

export async function fetchAlbums(): Promise<Album[]> {
  const { data } = await apiClient.get<ApiEnvelope<Album[]>>('/gallery/albums');
  return data.data ?? [];
}

export interface Photo {
  id: string;
  caption: string | null;
  createdAt: string;
  /** a signed, cacheable link to the picture */
  imageData: string;
  uploadedBy: { firstName: string; lastName: string } | null;
}

export const PHOTO_PAGE_SIZE = 30;

export interface PhotoPage {
  album: Pick<Album, 'id' | 'title' | 'description' | 'category'>;
  photos: Photo[];
  page: number;
  totalPages: number;
}

export async function fetchPhotoPage(albumId: string, page: number): Promise<PhotoPage> {
  const { data } = await apiClient.get<ApiEnvelope<{ album: PhotoPage['album']; photos: Photo[] }>>(`/gallery/albums/${albumId}/photos`, {
    params: { page, limit: PHOTO_PAGE_SIZE },
  });
  return { album: data.data.album, photos: data.data.photos ?? [], page, totalPages: data.meta?.totalPages ?? 1 };
}

/** POST /gallery/albums/:id/photos — one photo as a base64 data URI (PNG / JPEG / WebP, under 6 MB). */
export async function uploadPhoto(albumId: string, imageData: string, caption: string): Promise<void> {
  await apiClient.post(`/gallery/albums/${albumId}/photos`, { imageData, ...(caption.trim() ? { caption: caption.trim() } : {}) }, { timeout: 60_000 });
}

/** The picture types the server accepts. */
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** What the picker gave us for one photo (the fields we use). */
export interface PickedAsset {
  base64?: string;
  type?: string;
  fileName?: string;
  uri?: string;
}

/** A base64 data URI for an upload — or the reason this picture cannot be uploaded. */
export function toDataUri(asset: PickedAsset): { uri: string } | { error: string } {
  if (!asset.base64) return { error: 'The photo could not be read' };
  const type = (asset.type || 'image/jpeg').toLowerCase();
  if (!ACCEPTED_TYPES.includes(type)) return { error: `${asset.fileName || 'A photo'} is not a JPEG, PNG or WebP picture` };
  return { uri: `data:${type};base64,${asset.base64}` };
}
