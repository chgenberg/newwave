/** Marknaderna som söks av, en i taget och på marknadens språk. Delas av sökningen och sidan. */
export type Marknad = { kod: string; namn: string; sprak: string; land?: string };

export const MARKNADER: Marknad[] = [
  { kod: "SE", namn: "Sverige", sprak: "svenska", land: "SE" },
  { kod: "NO", namn: "Norge", sprak: "norska", land: "NO" },
  { kod: "DK", namn: "Danmark", sprak: "danska", land: "DK" },
  { kod: "DE", namn: "Tyskland", sprak: "tyska", land: "DE" },
  { kod: "INT", namn: "Internationellt", sprak: "engelska" },
];

export const marknadsnamn = (kod: string) => MARKNADER.find((m) => m.kod === kod)?.namn ?? kod;
