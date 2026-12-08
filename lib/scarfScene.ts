/**
 * Var och när halsduken fotograferas. Platsen följer sporten (ishall för hockey, idrottshall för handboll och innebandy,
 * fotbollsplan för fotboll) och ljuset, marken och kläderna följer årstiden, så att bilderna ser ut att vara tagna hos
 * klubben den här veckan. Texterna är på engelska, eftersom bildmodellen beställs på engelska.
 */

export type Season = "vinter" | "vår" | "sommar" | "höst";
/** Var i anläggningen fotot tas: vid ingången, där publiken står, eller på en öppen yta intill spelplanen. */
export type Spot = "entrance" | "stand" | "open";
type Air = "ute" | "hall" | "ishall";

/** Årstiden i Sverige för ett datum. `winter` tvingar fram vinter – en julhalsduk fotograferas inte i sommargrönska. */
export function seasonOf(date = new Date(), winter = false): Season {
  if (winter) return "vinter";
  const month = date.getUTCMonth();
  return month === 11 || month <= 1 ? "vinter" : month <= 4 ? "vår" : month <= 7 ? "sommar" : "höst";
}

const NATURE: Record<Season, string> = {
  vinter: "It is winter in Sweden: cold air, bare trees, and patches of snow and ice on the ground.",
  vår: "It is early spring in Sweden: bare branches with the first buds and dry ground with leftover winter grit.",
  sommar: "It is summer in Sweden: leafy green trees, green grass and people in light clothes.",
  höst: "It is autumn in Sweden: wet ground and yellow leaves lying about.",
};
const DAYLIGHT: Record<Season, string> = {
  vinter: "Flat grey winter daylight.",
  vår: "Pale spring sunshine.",
  sommar: "Bright, plain summer daylight.",
  höst: "Overcast grey daylight.",
};
const EVENING: Record<Season, string> = {
  vinter: "It is early evening, already dark, and ordinary outdoor lamps are lit.",
  vår: "It is early evening at dusk, and ordinary outdoor lamps have just come on.",
  sommar: "It is a light summer evening with the sun low and no lamps lit.",
  höst: "It is early evening at dusk, and ordinary outdoor lamps are lit.",
};

/** Det som syns av årstiden utomhus: naturen och ljuset. */
export const outdoors = (season: Season, evening = false) => `${NATURE[season]} ${evening ? EVENING[season] : DAYLIGHT[season]}`;

type Place = Record<Spot, string> & {
  /** Var läktaren och den öppna ytan ligger. Ingången är alltid ute. */
  air: Air;
  /** En plats som bara finns en årstid – skidspår och bandyis fotograferas alltid i vinter. */
  always?: Season;
};

const PLACES = {
  plan: {
    entrance: "standing outside the entrance of a small local Swedish football ground before a match, with the clubhouse, a bicycle rack and a few other supporters behind",
    stand: "standing in the small stand of a local Swedish football ground before kick-off, with the pitch and a few other supporters behind",
    open: "standing by the touchline fence of a local Swedish football pitch before a match, with the pitch, a goal and the clubhouse behind",
    air: "ute",
  },
  hall: {
    entrance: "standing outside the entrance of a local Swedish sports hall before a match, with the car park, a bicycle rack and a few other spectators behind",
    stand: "standing in the pull-out stand inside a local Swedish sports hall before a match, with the court and a few other spectators behind, in ordinary fluorescent hall lighting",
    open: "standing at the edge of the court inside a local Swedish sports hall, with the wooden floor with coloured court lines, wall bars and a small pull-out stand behind, in ordinary fluorescent hall lighting",
    air: "hall",
  },
  ishall: {
    entrance: "standing outside the entrance of a local Swedish ice rink before a match, with the car park and a few other supporters behind",
    stand: "standing in the stand inside a local Swedish ice rink before a match, with the ice, the boards and the plexiglass behind, in ordinary cold arena lighting",
    open: "standing on the walkway behind the boards inside a local Swedish ice rink, with the empty ice, the boards and the plexiglass behind, in ordinary cold arena lighting",
    air: "ishall",
  },
  bandy: {
    entrance: "standing outside the entrance of a local Swedish bandy arena before a match, with the car park and a few other supporters behind",
    stand: "standing in the open-air stand of a local Swedish bandy arena before a match, with the large outdoor ice sheet and the floodlight masts behind",
    open: "standing beside the snow bank at the edge of the large outdoor ice sheet of a local Swedish bandy arena, with the ice and a small stand behind",
    air: "ute",
    always: "vinter",
  },
  bana: {
    entrance: "standing outside the gate of a local Swedish athletics ground on a competition day, with a bicycle rack and a few other club members behind",
    stand: "standing in the small stand of a local Swedish athletics ground on a competition day, with the running track behind",
    open: "standing on the grass beside the running track of a local Swedish athletics ground, with the track lanes and a small stand behind",
    air: "ute",
  },
  stall: {
    entrance: "standing outside the stable of a local Swedish riding club, with the stable doors and a paddock fence behind",
    stand: "standing by the rail of the outdoor riding arena of a local Swedish riding club, with a few show jumps and a paddock behind",
    open: "standing on the gravel yard of a local Swedish riding club, with the stable building and a paddock fence behind",
    air: "ute",
  },
  skog: {
    entrance: "standing at the edge of a forest car park on the day of a Swedish orienteering event, with pine forest and a few other runners behind",
    stand: "standing in a forest clearing on the day of a Swedish orienteering event, with pine trees and a few small club tents behind",
    open: "standing in an open forest clearing on the day of a Swedish orienteering event, with pine trees and a few small club tents behind",
    air: "ute",
  },
  spår: {
    entrance: "standing outside the clubhouse at a local Swedish ski stadium, with deep snow, a ski rack and a few other skiers behind",
    stand: "standing in the snow at the finish area of a local Swedish ski stadium, with groomed tracks and spruce forest behind",
    open: "standing in the snow beside the groomed cross-country tracks at a local Swedish ski stadium, with spruce forest behind",
    air: "ute",
    always: "vinter",
  },
  golf: {
    entrance: "standing outside the clubhouse of a local Swedish golf club, with a few golf trolleys and the car park behind",
    stand: "standing on the clubhouse terrace of a local Swedish golf club, with the eighteenth green behind",
    open: "standing beside the first tee of a local Swedish golf course, with the fairway and the clubhouse behind",
    air: "ute",
  },
  tennis: {
    entrance: "standing outside the clubhouse of a local Swedish tennis club, with a bicycle rack and a few other members behind",
    stand: "standing by the fence of the outdoor courts of a local Swedish tennis club, with the nets and the clubhouse behind",
    open: "standing beside the outdoor courts of a local Swedish tennis club, with the nets, the fence and the clubhouse behind",
    air: "ute",
  },
  simhall: {
    entrance: "standing outside the entrance of a local Swedish public swimming hall, with a bicycle rack and a few other visitors behind",
    stand: "standing in the spectator gallery of a local Swedish swimming hall, with the pool and the lane ropes behind, in ordinary indoor lighting",
    open: "standing in the foyer of a local Swedish swimming hall, with the pool visible through a large window behind, in ordinary indoor lighting",
    air: "hall",
  },
  bowling: {
    entrance: "standing outside the entrance of a local Swedish bowling alley, with the car park and a few other players behind",
    stand: "standing behind the lanes inside a local Swedish bowling alley, with the lanes and the ball returns behind, in ordinary indoor lighting",
    open: "standing behind the lanes inside a local Swedish bowling alley, with the lanes and the ball returns behind, in ordinary indoor lighting",
    air: "hall",
  },
  motor: {
    entrance: "standing in the paddock of a local Swedish motor sport track on a race day, with a few parked vans and trailers behind",
    stand: "standing on the spectator bank of a local Swedish motor sport track on a race day, with the track and the tyre barriers behind",
    open: "standing by the fence of a local Swedish motor sport track, with the track and the tyre barriers behind",
    air: "ute",
  },
  vatten: {
    entrance: "standing outside the boathouse of a local Swedish boat club, with a few boats on trailers behind",
    stand: "standing on the jetty of a local Swedish boat club, with the water and a few moored boats behind",
    open: "standing on the jetty by the boathouse of a local Swedish boat club, with the water and a few moored boats behind",
    air: "ute",
  },
  /** Sporter utan egen plats, och klubbar där sporten inte är känd. */
  klubb: {
    entrance: "standing outside the clubhouse of a local Swedish sports club, with a bicycle rack and a few other club members behind",
    stand: "standing in the small stand of a local Swedish sports ground, with the field and a few other club members behind",
    open: "standing on the gravel outside the clubhouse of a local Swedish sports ground, with the field and a fence behind",
    air: "ute",
  },
  /** Företag och föreningar utanför idrotten. */
  vardag: {
    entrance: "standing on an ordinary Swedish town street, with shop fronts, parked bicycles and a few passers-by behind",
    stand: "standing outside the entrance of an ordinary Swedish workplace, with a brick wall and a few parked cars behind",
    open: "standing in the car park outside an ordinary Swedish workplace, with a brick wall and a few parked cars behind",
    air: "ute",
  },
} satisfies Record<string, Place>;

/**
 * Sportens egen arena, för klubbflödets foton (`settingOf({ exakt: true })`, Christopher 7 december 2026): en
 * pingisklubb fotograferas i en pingishall och en handbollsklubb vid en handbollsplan – inte i "en idrottshall". Halsduks-
 * agenten använder dem inte och fotograferar som förut.
 */
const hallen = (event: string, var_: string, bakom: string): Place => ({
  entrance: `standing outside the entrance of a local Swedish sports hall on ${event}, with the car park, a bicycle rack and a few other people behind`,
  stand: `standing ${var_} on ${event}, with ${bakom} and a few other people behind, in ordinary bright indoor lighting`,
  open: `standing ${var_}, with ${bakom} behind, in ordinary bright indoor lighting`,
  air: "hall",
});
const ARENOR = {
  bordtennis: hallen("a table tennis competition day", "in a local Swedish table tennis hall", "blue table tennis tables with nets and low dark barriers between the playing areas"),
  handboll: hallen("a handball match day", "beside a handball court in a local Swedish sports hall", "a handball goal with its net, the six-metre line and a small pull-out stand"),
  innebandy: hallen("a floorball match day", "beside the low white boards of a floorball rink in a local Swedish sports hall", "the rink, a small floorball goal and a pull-out stand"),
  basket: hallen("a basketball match day", "beside a basketball court in a local Swedish sports hall", "a basketball hoop and backboard, the court lines and a small pull-out stand"),
  volleyboll: hallen("a volleyball match day", "beside a volleyball court in a local Swedish sports hall", "the high volleyball net, the court lines and a small pull-out stand"),
  badminton: hallen("a badminton competition day", "in a local Swedish badminton hall", "several badminton courts with nets and court lines"),
  futsal: hallen("a futsal match day", "beside a futsal court in a local Swedish sports hall", "a small futsal goal, the court lines and a pull-out stand"),
  gymnastik: hallen("a gymnastics competition day", "in a local Swedish gymnastics hall", "mats, a vaulting table, rings and wall bars"),
  cheer: hallen("a cheerleading competition day", "in a local Swedish cheerleading hall", "the large blue sprung floor mats"),
  brottning: hallen("a wrestling competition day", "in a local Swedish wrestling hall", "the large round wrestling mat"),
  dojo: hallen("a training day", "in a local Swedish martial arts dojo", "tatami mats covering the floor"),
  boxning: hallen("a boxing gala day", "in a local Swedish boxing gym", "a boxing ring and punching bags"),
  faktning: hallen("a fencing competition day", "in a local Swedish fencing hall", "the long fencing pistes on the floor"),
  dans: hallen("a dance competition day", "in a local Swedish dance studio", "a mirror wall, a ballet barre and a wooden dance floor"),
  squash: hallen("a squash competition day", "in a local Swedish squash centre", "glass-backed squash courts"),
  padel: hallen("a padel tournament day", "in a local Swedish indoor padel centre", "padel courts with glass walls and nets"),
  lyft: hallen("a lifting competition day", "in a local Swedish weightlifting gym", "lifting platforms, barbells and weight plates"),
  klattring: hallen("a climbing competition day", "in a local Swedish climbing gym", "high climbing walls with colourful holds"),
  biljard: {
    entrance: "standing outside the entrance of a local Swedish billiard hall, with the car park and a few other players behind",
    stand: "standing inside a local Swedish billiard hall, with green billiard tables under low hanging lamps behind, in ordinary indoor lighting",
    open: "standing inside a local Swedish billiard hall, with green billiard tables under low hanging lamps behind, in ordinary indoor lighting",
    air: "hall",
  },
  curling: {
    entrance: "standing outside the entrance of a local Swedish curling hall before a match, with the car park and a few other players behind",
    stand: "standing behind the glass of a local Swedish curling hall, with the curling sheets, the red and blue house rings and curling stones on the ice behind, in ordinary cold hall lighting",
    open: "standing at the end of a curling sheet in a local Swedish curling hall, with the house rings and curling stones on the ice behind, in ordinary cold hall lighting",
    air: "ishall",
  },
  skytte: {
    entrance: "standing outside the clubhouse of a local Swedish shooting club, with the car park and a few other members behind",
    stand: "standing behind the shooting stands of the outdoor range of a local Swedish shooting club, with the range and the target frames far away behind",
    open: "standing by the clubhouse of the outdoor range of a local Swedish shooting club, with the range and the target frames far away behind",
    air: "ute",
  },
  bagskytte: {
    entrance: "standing outside the clubhouse of a local Swedish archery club, with a few other archers behind",
    stand: "standing beside the outdoor archery range of a local Swedish archery club, with the round archery targets on straw butts across the grass behind",
    open: "standing on the grass of the outdoor archery range of a local Swedish archery club, with the round archery targets on straw butts behind",
    air: "ute",
  },
  cykel: {
    entrance: "standing outside the clubhouse of a local Swedish cycling club, with road bikes leaning against a rack behind",
    stand: "standing at the start and finish area of a local Swedish cycling race, with a quiet country road, a few road bikes and the finish banner frame without text behind",
    open: "standing by a quiet country road where a local Swedish cycling club meets, with a few riders and their road bikes behind",
    air: "ute",
  },
  boule: {
    entrance: "standing outside the clubhouse of a local Swedish boule club, with a few other players behind",
    stand: "standing beside the gravel boule courts of a local Swedish boule club, with players, boule balls on the gravel and the court borders behind",
    open: "standing beside the gravel boule courts of a local Swedish boule club, with boule balls on the gravel and the court borders behind",
    air: "ute",
  },
  amerikansk: {
    entrance: "standing outside the gate of a local Swedish american football ground on a game day, with a few other supporters behind",
    stand: "standing in the small stand of a local Swedish american football ground before kick-off, with the yard lines and the tall goalposts behind",
    open: "standing on the sideline of a local Swedish american football field, with the yard lines and the tall goalposts behind",
    air: "ute",
  },
  rugby: {
    entrance: "standing outside the gate of a local Swedish rugby ground on a match day, with a few other supporters behind",
    stand: "standing in the small stand of a local Swedish rugby ground before kick-off, with the pitch and the H-shaped rugby posts behind",
    open: "standing on the touchline of a local Swedish rugby pitch, with the pitch and the H-shaped rugby posts behind",
    air: "ute",
  },
  baseboll: {
    entrance: "standing outside the gate of a local Swedish baseball field on a game day, with a few other supporters behind",
    stand: "standing behind the backstop fence of a local Swedish baseball field, with the diamond, the bases and the outfield behind",
    open: "standing beside the dugout of a local Swedish baseball field, with the diamond and the bases behind",
    air: "ute",
  },
  flyg: {
    entrance: "standing outside the clubhouse of a local Swedish flying club, with a small airfield and a hangar behind",
    stand: "standing by the edge of the airfield of a local Swedish flying club, with small single-engine planes and a hangar behind",
    open: "standing on the grass by the hangar of a local Swedish flying club, with small planes and the runway behind",
    air: "ute",
  },
} satisfies Record<string, Place>;

/** Klubbflödets sporter, före de vanliga platserna. Ordningen spelar roll: "amerikansk fotboll" före fotboll, "bordtennis" före tennis. */
const EXAKT_SPORT: [RegExp, keyof typeof ARENOR][] = [
  [/bordtennis|pingis/, "bordtennis"],
  [/handboll/, "handboll"],
  [/innebandy/, "innebandy"],
  [/basket/, "basket"],
  [/voll?e?yboll/, "volleyboll"],
  [/badminton/, "badminton"],
  [/futsal/, "futsal"],
  [/cheer/, "cheer"],
  [/gymnastik/, "gymnastik"],
  [/brottning/, "brottning"],
  [/budo|judo|karate|taekwondo|jiu|aikido|kampsport/, "dojo"],
  [/boxning/, "boxning"],
  [/fäktning/, "faktning"],
  [/dans/, "dans"],
  [/squash/, "squash"],
  [/padel/, "padel"],
  [/styrkelyft|tyngdlyft/, "lyft"],
  [/klättring/, "klattring"],
  [/biljard/, "biljard"],
  [/curling/, "curling"],
  [/bågskytte/, "bagskytte"],
  [/sportskytte|^skytte/, "skytte"],
  [/^cykel|cykling/, "cykel"],
  [/boule|petanque/, "boule"],
  [/amerikansk fotboll/, "amerikansk"],
  [/rugby/, "rugby"],
  [/baseboll|softboll/, "baseboll"],
  [/flygsport|flyg/, "flyg"],
];

/** Den exakta arenan för en sport, eller null när sporten har en vanlig plats (fotbollsplan, ishall …). */
export function arenaOf(sport: string | null | undefined): keyof typeof ARENOR | null {
  const name = (sport ?? "").toLocaleLowerCase("sv-SE");
  if (/skidskytte/.test(name)) return null;
  return EXAKT_SPORT.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

type PlaceId = keyof typeof PLACES | keyof typeof ARENOR;
const ALLA: Record<PlaceId, Place> = { ...PLACES, ...ARENOR };

/** Sporten avgör platsen. Ordningen spelar roll: "innebandy" ska inte bli bandy, och "bordtennis" inte tennis. */
const BY_SPORT: [RegExp, PlaceId][] = [
  [/innebandy|handboll|basket|voll?e?yboll|badminton|bordtennis|gymnastik|brottning|boxning|budo|judo|karate|taekwondo|fäktning|styrkelyft|tyngdlyft|dans|cheer|squash|handikapp|futsal/, "hall"],
  [/bowling|biljard/, "bowling"],
  [/simning|sportdykning/, "simhall"],
  [/bandy/, "bandy"],
  [/ishockey|konståkning|curling|skridsko/, "ishall"],
  [/fotboll|rugby|landhockey|baseboll|frisbee/, "plan"],
  [/friidrott|gång|mångkamp|tria/, "bana"],
  [/ridsport/, "stall"],
  [/orientering/, "skog"],
  [/segling|kanot|rodd|vattenskid|racerbåt/, "vatten"],
  [/skidor|skidskytte/, "spår"],
  [/bangolf/, "klubb"],
  [/golf/, "golf"],
  [/tennis/, "tennis"],
  [/motor|bilsport/, "motor"],
];

export function placeOf(sport: string | null | undefined, everyday = false): PlaceId {
  if (everyday) return "vardag";
  const name = (sport ?? "").toLocaleLowerCase("sv-SE");
  return BY_SPORT.find(([pattern]) => pattern.test(name))?.[1] ?? "klubb";
}

/** Vanliga människor i olika åldrar. Kläderna väljs för sig, efter årstid och plats. */
const FACES = [
  "a woman of about 45 with glasses and shoulder-length brown hair",
  "a man of about 55 with a greying beard",
  "a woman of about 30 with her hair in a loose ponytail",
  "a man of about 25 with short dark hair",
  "a woman of about 60 with short grey hair",
  "a man of about 40 with stubble",
];

type Wear = Season | "hall";
const CLOTHES: Record<Wear, string[]> = {
  vinter: ["a plain dark puffer jacket", "a plain dark parka", "a plain grey wool coat", "a plain black winter jacket and a plain dark beanie", "a plain navy quilted jacket", "a plain dark softshell jacket and a plain grey beanie"],
  vår: ["a plain navy windbreaker", "an open dark jacket over a plain grey hoodie", "a plain beige light jacket", "a plain black softshell jacket", "a plain dark denim jacket", "a plain green rain jacket"],
  sommar: ["a plain white t-shirt", "an open light shirt over a plain grey t-shirt", "a plain navy polo shirt", "a light denim jacket over a plain t-shirt", "a plain short-sleeved shirt", "a thin grey cardigan over a plain t-shirt"],
  höst: ["a plain dark rain jacket", "a dark puffer vest over a plain grey sweater", "a plain olive parka", "a plain black windbreaker", "a plain navy quilted jacket", "a plain dark softshell jacket"],
  hall: ["a plain grey hoodie", "a plain dark knitted sweater", "a plain navy fleece jacket", "an open dark jacket over a plain t-shirt", "a plain dark cardigan", "a plain black sweatshirt"],
};

export type Setting = {
  season: Season;
  place: PlaceId;
  /** Platsen som en bisats ("standing … behind."), med årstiden när fotot tas utomhus, och vad folk har på sig där. */
  at: (spot: Spot, evening?: boolean) => { where: string; wear: Wear };
};

/** Platsen och årstiden för en klubb. `winter` är sant för julhalsdukar. */
export function settingOf(input: { sport?: string | null; everyday?: boolean; date?: Date; winter?: boolean; exakt?: boolean }): Setting {
  const place: PlaceId = (input.exakt && !input.everyday ? arenaOf(input.sport) : null) ?? placeOf(input.sport, input.everyday);
  const spec: Place = ALLA[place];
  const season = spec.always ?? seasonOf(input.date, input.winter);
  return {
    season,
    place,
    at: (spot, evening = false) => {
      const inside = spot !== "entrance" && spec.air !== "ute";
      // I en ishall är det kallt året om; i en idrottshall har folk tagit av sig jackan.
      return { where: `${spec[spot]}.${inside ? "" : ` ${outdoors(season, evening)}`}`, wear: inside ? (spec.air === "ishall" ? "vinter" : "hall") : season };
    },
  };
}

/** En person per bild: olika ansikten och olika kläder, varannan kvinna och varannan man. */
export function people(wear: Wear[]) {
  const [face, cloth] = [Math.floor(Math.random() * FACES.length), Math.floor(Math.random() * 6)];
  return wear.map((w, i) => `${FACES[(face + i) % FACES.length]}, in ${CLOTHES[w][(cloth + i) % CLOTHES[w].length]}`);
}

/** Samma nyckel ger alltid samma tal: FNV-1a med en slutblandning, så att också de låga bitarna sprids. */
function hash(key: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Åldrarna i tre grupper – yngre, mitt i livet, äldre – och hår och skägg som passar gruppen, per kön. */
const AGES = [
  [22, 26, 30, 34],
  [38, 42, 46, 50],
  [55, 60, 65, 70],
];
const LOOKS: Record<"woman" | "man", string[][]> = {
  woman: [
    ["her blonde hair in a loose ponytail", "long dark hair", "a short dark bob", "curly brown shoulder-length hair", "long red hair", "her dark hair in a bun"],
    ["shoulder-length brown hair", "a blonde bob", "dark hair tied back", "short brown hair", "curly dark hair", "long fair hair in a ponytail"],
    ["short grey hair", "a grey bob", "shoulder-length white hair", "short blonde hair going grey", "grey hair tied back", "curly grey hair"],
  ],
  man: [
    ["short dark hair", "short blond hair", "curly brown hair", "a short dark beard", "a shaved head and light stubble", "medium-length fair hair"],
    ["stubble and short brown hair", "a short greying beard", "a shaved head", "short dark hair and a full beard", "thinning blond hair", "short red hair and a trimmed beard"],
    ["a greying beard", "short grey hair", "a bald head and a white moustache", "thinning white hair", "a full white beard", "grey hair combed back"],
  ],
};
/** Var en klubbs foto tas: på läktaren eller på den öppna ytan intill spelplanen. */
const CLUB_SPOTS: Spot[] = ["stand", "open"];

/**
 * Personen och platsen i en klubbs foton. Nyckeln (klubben och designen) avgör kön, ålder, hår, glasögon och var i
 * anläggningen fotot tas – 288 olika personer på två platser. Två klubbar får därför inte samma person, vilket de
 * fick när sex ansikten lottades, och en klubbs foton i samma kollektion visar samma person.
 */
export function personFor(key: string): { face: string; spot: Spot; clothes: (wear: Wear) => string } {
  let n = hash(key);
  const pick = (count: number) => {
    const i = n % count;
    n = Math.floor(n / count);
    return i;
  };
  const sex = pick(2) ? "woman" : "man";
  const group = pick(AGES.length);
  const age = AGES[group][pick(AGES[group].length)];
  const look = LOOKS[sex][group][pick(LOOKS[sex][group].length)];
  const glasses = pick(3) === 0;
  const spot = CLUB_SPOTS[pick(CLUB_SPOTS.length)];
  const cloth = pick(6);
  return { face: `a ${sex} of about ${age} with ${glasses ? "glasses and " : ""}${look}`, spot, clothes: (wear) => CLOTHES[wear][cloth % CLOTHES[wear].length] };
}

/** Platserna med vanliga ord, för klubbregistret. */
const PLATS_NAMN: Record<PlaceId, string> = {
  plan: "Fotbollsplan", hall: "Idrottshall", ishall: "Ishall", bandy: "Bandybana", bana: "Friidrottsarena", stall: "Ridklubb och stall", skog: "Orienteringsskog", spår: "Skidstadion",
  golf: "Golfbana", tennis: "Tennisbanor", simhall: "Simhall", bowling: "Bowlinghall", motor: "Motorbana", vatten: "Båtklubb vid vattnet", klubb: "Klubbstuga och idrottsplats", vardag: "Stadsmiljö",
  bordtennis: "Pingishall", handboll: "Handbollsplan i idrottshall", innebandy: "Innebandyrink", basket: "Basketplan", volleyboll: "Volleybollplan", badminton: "Badmintonhall", futsal: "Futsalplan",
  gymnastik: "Gymnastiksal", cheer: "Cheerleadinghall", brottning: "Brottningshall", dojo: "Dojo med tatamimattor", boxning: "Boxningsklubb med ring", faktning: "Fäktsal", dans: "Dansstudio",
  squash: "Squashhall", padel: "Padelhall", lyft: "Tyngdlyftningsgym", klattring: "Klätterhall", biljard: "Biljardhall", curling: "Curlinghall", skytte: "Skyttebana", bagskytte: "Bågskyttebana",
  cykel: "Cykelklubb vid landsvägen", boule: "Boulebanor", amerikansk: "Plan för amerikansk fotboll", rugby: "Rugbyplan", baseboll: "Basebollplan", flyg: "Flygfält",
};

/** Var klubbflödet fotograferar en klubb med sporten, med vanliga ord ("Pingishall"). */
export const platsNamn = (sport: string | null | undefined) => PLATS_NAMN[arenaOf(sport) ?? placeOf(sport)];
