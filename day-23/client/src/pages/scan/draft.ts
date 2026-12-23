import type { DraftPage } from '@/lib/capture';

/** Pages handed from the opening screen to the scan screen (kept in memory only). */
export interface ScanDraft {
  pages: DraftPage[];
  title: string;
  /** Public sample shown with its credit. */
  sampleId: string | null;
}

let draft: ScanDraft | null = null;
export const setDraft = (d: ScanDraft) => {
  draft = d;
};
export const takeDraft = () => draft;
