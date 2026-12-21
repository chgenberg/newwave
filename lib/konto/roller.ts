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
  /** Se New Waves priser: i beställningarna, prislistan och förslagen. */
  "priser",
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
  designer: ["design", "register", "order", "rapporter", "priser"],
  granskare: ["design", "godkanna", "publicera", "order", "rapporter", "priser"],
  saljare: ["salj", "bestalla", "rapporter", "priser"],
  partner: ["salj", "bestalla", "priser"],
  klubb: ["bestalla", "priser"],
  lasare: ["rapporter", "priser"],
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
/** Som `arPersonal`, men med personens egna rättigheter (`behorigheterMed`). */
export const arPersonalMed = (egna: readonly Behorighet[]) => PERSONAL.some((b) => egna.includes(b));

/**
 * Roller som bara når sina egna klubbar (krav 14.2, 14.5): säljaren, partnern och klubben. Klubbarna står i
 * `user_clubs` (lib/konto/repo.ts mittKlubbar); utan någon klubb når de ingen.
 */
export const KLUBBSPARR: readonly Roll[] = ["saljare", "partner", "klubb"];
export const arKlubbsparr = (roll: Roll | null | undefined) => Boolean(roll && KLUBBSPARR.includes(roll));

/**
 * Rättigheter per person: det administratören slår av och på för en enskild användare. Rollen är standard, och ett val
 * gäller bara så länge användaren har samma roll (`for_roll` i `member_rights`). Varje rättighet motsvarar en eller
 * flera behörigheter, som är det koden frågar efter.
 */
export const RATTER = ["redigera", "godkanna", "publicera", "forslag", "bestalla", "priser"] as const;
export type Ratt = (typeof RATTER)[number];
export const RATT_NAMN: Record<Ratt, string> = { redigera: "Redigera", godkanna: "Godkänna", publicera: "Publicera", forslag: "Göra förslag", bestalla: "Beställa", priser: "Se priser" };
const RATT_GER: Record<Ratt, readonly Behorighet[]> = { redigera: ["design", "register"], godkanna: ["godkanna"], publicera: ["publicera"], forslag: ["salj"], bestalla: ["bestalla"], priser: ["priser"] };

const PERSONALENS: readonly Ratt[] = ["redigera", "godkanna", "publicera", "bestalla", "priser"];
/**
 * Rättigheterna som går att ändra för en roll. Administratören har alltid allt. Roller med klubbspärr kan aldrig få
 * redigera, godkänna eller publicera: de når bara portalen och sina egna klubbar.
 */
const JUSTERBARA: Record<Roll, readonly Ratt[]> = {
  admin: [],
  designer: PERSONALENS,
  granskare: PERSONALENS,
  lasare: PERSONALENS,
  saljare: ["forslag", "bestalla", "priser"],
  partner: ["forslag", "bestalla", "priser"],
  klubb: ["bestalla", "priser"],
};
export const justerbara = (roll: Roll): readonly Ratt[] => JUSTERBARA[roll];
export const isRatt = (r: unknown): r is Ratt => RATTER.includes(r as Ratt);

/** Har rollen rättigheten utan att administratören har ändrat något? */
export const rollensRatt = (roll: Roll, r: Ratt) => MATRIS[roll].includes(RATT_GER[r][0]);

/** Ingår rättigheten i behörigheterna? */
export const harRatt = (egna: readonly Behorighet[], r: Ratt) => egna.includes(RATT_GER[r][0]);

export type RattVal = Partial<Record<Ratt, boolean>>;

/** Rollens behörigheter med administratörens val för personen. */
export function behorigheterMed(roll: Roll, val: RattVal = {}): readonly Behorighet[] {
  const ut = new Set(MATRIS[roll]);
  for (const r of JUSTERBARA[roll]) {
    const pa = val[r];
    if (pa === undefined || pa === rollensRatt(roll, r)) continue;
    for (const b of RATT_GER[r]) {
      if (pa) ut.add(b);
      else ut.delete(b);
    }
  }
  return BEHORIGHETER.filter((b) => ut.has(b));
}
