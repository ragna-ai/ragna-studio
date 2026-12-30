export interface ProcessorJob {
  id?: string;
  name: string;
  data: unknown;
  opts: { attempts?: number };
  attemptsMade: number;
}

export interface ProcessorSuccess {
  success: true;
}
