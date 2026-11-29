import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type PublicationType = 'JOURNAL' | 'CONFERENCE' | 'PATENT' | 'BOOK_CHAPTER';

export const PUBLICATION_TYPES: { value: PublicationType; label: string; venueLabel: string }[] = [
  { value: 'JOURNAL', label: 'Journal', venueLabel: 'Journal name' },
  { value: 'CONFERENCE', label: 'Conference', venueLabel: 'Conference name' },
  { value: 'PATENT', label: 'Patent', venueLabel: 'Patent office' },
  { value: 'BOOK_CHAPTER', label: 'Book chapter', venueLabel: 'Book / publisher' },
];

/** GET /research — the signed-in staff member's own publications, newest first. */
export interface Publication {
  id: string;
  title: string;
  publicationType: PublicationType | string;
  journalName: string | null;
  /** ISO timestamp at 00:00 UTC of the day */
  publicationDate: string;
  doiOrLink: string | null;
  coAuthors: string | null;
  description: string | null;
}

export interface PublicationInput {
  title: string;
  publicationType: PublicationType;
  journalName: string | null;
  publicationDate: string; // YYYY-MM-DD
  doiOrLink: string | null;
  coAuthors: string | null;
  description: string | null;
}

export async function fetchPublications(): Promise<Publication[]> {
  const { data } = await apiClient.get<ApiEnvelope<Publication[]>>('/research');
  return data.data ?? [];
}

export async function createPublication(input: PublicationInput): Promise<Publication> {
  const { data } = await apiClient.post<ApiEnvelope<Publication>>('/research', input);
  return data.data;
}

export async function updatePublication(id: string, input: PublicationInput): Promise<Publication> {
  const { data } = await apiClient.patch<ApiEnvelope<Publication>>(`/research/${id}`, input);
  return data.data;
}

export async function deletePublication(id: string): Promise<void> {
  await apiClient.delete(`/research/${id}`);
}

/** A link the app may open for a DOI / URL, or null (patent numbers and free text have none). */
export function linkFor(value: string | null): string | null {
  const v = (value ?? '').trim();
  if (/^https?:\/\//i.test(v)) return v;
  const doi = /^(?:doi:\s*)?(10\.\d{4,9}\/\S+)$/i.exec(v);
  return doi ? `https://doi.org/${doi[1]}` : null;
}
