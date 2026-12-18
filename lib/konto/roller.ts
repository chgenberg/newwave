/**
 * Roller och behörigheter för användare i ett bolag. Ren data och rena funktioner, utan databas eller Next, så att
 * modulen kan användas var som helst (och flyttas till ett annat projekt).
 *
 * En användare har en roll per bolag (medlemskap). Rollen ger en fast uppsättning behörigheter. Behörigheterna är det
 * koden frågar efter; rollerna är det administratören väljer.
 */

export const BEHORIGHETER = [
  /** Bjuda in, ändra roll och ta bort användare i bolaget. */
  "anvandare",
  /** Skapa och ändra designer, wordmarks, kollektioner och material. */
  "design",
  /** Ändra klubbregistret: profiler, färger, smeknamn och märken. */
  "register",
  /** Godkänna designer, material och klubbmärken. */
  "godkanna",
  /** Publicera till webbshoppar och New Waves API. */
  "publicera",
  /** Se och hantera order och produktion. */
  "order",
  /** Lägga beställningar (bulk och B2B). */
  "bestalla",
  /** Arbeta med tilldelade klubbar som säljare: förslag och material. */
  "salj",
  /** Se översikter, dashboard och exportera rapporter. */
  "rapporter",
] as const;
export type Behorighet = (typeof BEHORIGHETER)[number];

export const ROLLER = ["admin", "designer", "granskare", "saljare", "partner", "klubb", "lasare"] as const;
export type Roll = (typeof ROLLER)[number];

export const ROLL_NAMN: Record<Roll, string> = {
  admin: "Administratör",
  designer: "Designer",
  granskare: "Granskare",
  saljare: "Säljare",
  partner: "Partner",
  klubb: "Klubb",
  lasare: "Läsare",
};

export const ROLL_BESKRIVNING: Record<Roll, string> = {
  admin: "Allt, och hanterar användarna i bolaget.",
  designer: "Skapar designer, material och sköter klubbregistret.",
  granskare: "Godkänner och publicerar designer och material.",
  saljare: "Arbetar med sina klubbar: förslag, material och beställningar.",
  partner: "Extern säljare eller partner: förslag, material och beställningar för sina klubbar.",
  klubb: "Klubbens beställare: klubbens godkända sortiment och beställningar.",
  lasare: "Ser översikter och rapporter.",
};

const MATRIS: Record<Roll, readonly Behorighet[]> = {
  admin: BEHORIGHETER,
  designer: ["design", "register", "order", "rapporter"],
  granskare: ["design", "godkanna", "publicera", "order", "rapporter"],
  saljare: ["salj", "bestalla", "rapporter"],
  partner: ["salj", "bestalla"],
  klubb: ["bestalla"],
  lasare: ["rapporter"],
};

export const isRoll = (r: unknown): r is Roll => ROLLER.includes(r as Roll);
export const isBehorighet = (b: unknown): b is Behorighet => BEHORIGHETER.includes(b as Behorighet);

export const behorigheter = (roll: Roll): readonly Behorighet[] => MATRIS[roll];
export const kan = (roll: Roll | null | undefined, b: Behorighet) => Boolean(roll && MATRIS[roll].includes(b));

/**
 * Personal i bolaget som hanterar klubbflödet. Motsvarar den gamla rollen "craft" (ett gemensamt lösenord för
 * Crafts personal): sidor som tidigare krävde den rollen kräver en roll med någon av de här behörigheterna.
 */
export const PERSONAL: readonly Behorighet[] = ["design", "godkanna", "publicera", "order"];
export const arPersonal = (roll: Roll | null | undefined) => Boolean(roll && PERSONAL.some((b) => kan(roll, b)));

/**
 * Roller som bara når sina egna klubbar (krav 14.2, 14.5): säljaren, partnern och klubben. Klubbarna står i
 * `user_clubs` (lib/konto/repo.ts mittKlubbar); utan någon klubb når de ingen.
 */
export const KLUBBSPARR: readonly Roll[] = ["saljare", "partner", "klubb"];
export const arKlubbsparr = (roll: Roll | null | undefined) => Boolean(roll && KLUBBSPARR.includes(roll));
