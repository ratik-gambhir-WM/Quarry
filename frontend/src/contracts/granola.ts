export type GranolaConnectionStatus = {
  available: boolean;
  connected: boolean;
  connectedAt: string | null;
};

export type GranolaNotesPage = {
  items: {
    id: string;
    title: string | null;
    ownerName: string | null;
    createdAt: string;
  }[];
  nextCursor: string | null;
};

export type GranolaImportContent = "summary" | "transcript";

export type GranolaImportResult =
  | { jobId: string; filename: string }
  | { fileId: string };

export interface GranolaApi {
  getGranolaConnection(): Promise<GranolaConnectionStatus>;
  connectGranola(apiKey: string): Promise<GranolaConnectionStatus>;
  disconnectGranola(): Promise<void>;
  listGranolaNotes(cursor?: string): Promise<GranolaNotesPage>;
  importGranolaNote(dealId: string, noteId: string, content?: GranolaImportContent): Promise<GranolaImportResult>;
}
