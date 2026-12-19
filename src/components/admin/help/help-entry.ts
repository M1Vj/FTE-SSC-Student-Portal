export type HelpEntry = {
  title: string;
  what: string;
  changes?: string[];
  publicSees: string;
  example?: string;
};

export type TourStep = { target: string; title: string; body: string };

export type TourDef = { page: string; version: number; steps: TourStep[] };
