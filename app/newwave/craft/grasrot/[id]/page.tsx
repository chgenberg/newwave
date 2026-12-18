/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GrasrotShop } from "@/components/newwave/grasrot/GrasrotShop";
import { CopyButton, PackageDownload } from "@/components/newwave/grasrot/PackageDownload";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { GRASROT_CLUBS, grasrotClub, inkSource } from "@/lib/newwave/grasrot/clubs";
import { clubInks } from "@/lib/newwave/grasrot/colors";
import { emblemSet, VARIANTS, type Variant } from "@/lib/newwave/grasrot/emblem";
import { type Artwork, type Check, FILE_SET, FONT_CHECK, fileHref, fileName, printChecks, VARIANT_TEXT } from "@/lib/newwave/grasrot/files";
import { heroImage } from "@/lib/newwave/grasrot/hero";
import { GRASROT_PRODUCTS } from "@/lib/newwave/grasrot/products";
import { shopProducts } from "@/lib/newwave/grasrot/shop";
import { captions, colorSv, SOCIAL_FORMATS, SOCIAL_SLIDES, type SocialFormat } from "@/lib/newwave/grasrot/social";
import type { ColorMode } from "@/lib/newwave/vector/write";
import { requireRole } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const club = grasrotClub((await params).id);
  return { title: `Craft · Gräsrot 360 · ${club?.name ?? "Förening"}` };
}

const LABEL: Record<Variant, string> = { original: "Original", solid: "Solid", negativ: "Negativ" };
const MODE: Record<ColorMode, string> = { spot: "Pantone", cmyk: "CMYK", rgb: "RGB" };
const DOT: Record<Check["level"], string> = { ok: "bg-[var(--m-gron)]", varning: "bg-[var(--m-orange)]", stopp: "bg-[var(--m-danger)]" };
const NIVA: Record<Check["level"], string> = { ok: "m-gron", varning: "m-orange", stopp: "m-rod" };
/** Leveransen i samma ordning som uppdraget: märke, kulörer, wordmark, webbshop, herobild, sociala medier, produktion. */
const SECTIONS = [
  ["klubbmarke", "Klubbmärke"],
  ["kulorer", "Kulörer"],
  ["ordmarke", "Wordmark"],
  ["webbshop", "Webbshop"],
  ["herobild", "Herobild"],
  ["sociala-medier", "Sociala medier"],
  ["produktion", "Produktion"],
] as const;
const link = "m-lank underline decoration-[var(--m-line-2)] underline-offset-4 hover:decoration-[var(--m-ink)]";

/** En del av leveransen: ett kort med rubriken, något till höger om den och innehållet under. */
function Del({ id, title, slut, children }: { id: string; title: string; slut?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="m-kort scroll-mt-20 px-6 pb-6 pt-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="m-rubrik2">{title}</h2>
        {slut}
      </div>
      {children}
    </section>
  );
}

/** En varning inför tryck, med den orange pricken. */
function Varning({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-2 flex max-w-[760px] gap-2.5 text-[14px] leading-snug">
      <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-[var(--m-orange)]" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function Tile({ id, name, artwork, variant, checks }: { id: string; name: string; artwork: Artwork; variant: Variant; checks: Check[] }) {
  const dl = (format: "pdf" | "eps" | "svg" | "png", mode?: ColorMode) => {
    const file = fileName(artwork, variant, format, mode);
    return (
      <a href={`${fileHref(id, file)}?dl=1`} download={`${id}-${file}`} className={link}>
        {format.toUpperCase()}
      </a>
    );
  };
  const preview = <img src={fileHref(id, fileName(artwork, variant, "svg"))} alt={`${name} ${artwork === "ordmarke" ? "wordmark" : "klubbmärke"}, ${LABEL[variant].toLowerCase()}`} loading="lazy" className="absolute inset-0 p-4" />;
  return (
    <li className="flex min-w-0 flex-col rounded-[var(--m-r-sm)] p-2 shadow-[inset_0_0_0_1px_var(--m-line)]">
      {/* Negativet är vitt på transparent och ser tomt ut öppnat för sig; det visas bara här, på klubbfärgen. */}
      {variant === "negativ" ? (
        <div className="m-bild aspect-[4/3] bg-[var(--club)]">{preview}</div>
      ) : (
        <a href={fileHref(id, fileName(artwork, variant, "svg"))} target="_blank" rel="noreferrer" className="m-bild aspect-[4/3] bg-[var(--m-bg)]">
          {preview}
        </a>
      )}
      <div className="px-1.5 pt-3">
        <p className="font-semibold">{LABEL[variant]}</p>
        <p className="m-dam">{VARIANT_TEXT[variant].split(" – ")[1]}</p>
      </div>

      <table className="mt-3 w-full text-[13px]">
        <tbody>
          {(["spot", "cmyk", "rgb"] as const).map((mode) => (
            <tr key={mode} className="border-t border-[var(--m-line)]">
              <th scope="row" className="m-oga-utan py-2 pl-1.5 text-left">
                {MODE[mode]}
              </th>
              {variant === "negativ" && mode === "cmyk" ? (
                <td colSpan={2} className="py-2 pr-1.5 text-right text-[12.5px] text-[var(--m-muted)]">
                  Vitt trycks inte i CMYK
                </td>
              ) : (
                <>
                  <td className="py-2 text-right">{dl("pdf", mode)}</td>
                  <td className="py-2 pr-1.5 text-right">{dl("eps", mode)}</td>
                </>
              )}
            </tr>
          ))}
          <tr className="border-t border-[var(--m-line)]">
            <th scope="row" className="m-oga-utan py-2 pl-1.5 text-left">
              Skärm
            </th>
            <td className="py-2 text-right">{dl("svg")}</td>
            <td className="py-2 pr-1.5 text-right">{dl("png")}</td>
          </tr>
        </tbody>
      </table>

      {checks.length ? (
        <ul className="flex flex-col gap-1.5 border-t border-[var(--m-line)] px-1.5 pb-1 pt-2.5">
          {checks.map((c) => (
            <li key={c.text} className="flex gap-2 text-[13px] leading-snug">
              <span className={`mt-[6px] h-2 w-2 shrink-0 rounded-full ${DOT[c.level]}`} aria-label={c.level} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{c.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export default async function GrasrotClubPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireRole("craft", `/newwave/craft/grasrot/${encodeURIComponent(id)}`);
  const club = grasrotClub(id);
  const pending = emblemSet(id);
  if (!club || !pending) notFound();
  const [set, inks] = await Promise.all([pending, clubInks(id)]);
  // `text` ligger bakom frågetecknet; `note` är en varning inför tryck och står kvar under rubriken.
  const artworks: { artwork: Artwork; title: string; label: string; text: string; note?: string }[] = [
    { artwork: "klubbmarke", title: "Klubbmärke", label: "Om klubbmärket", text: "Märket finns i tre varianter. Solid och negativ är en färg – svart på ljusa plagg, vitt på mörka." },
    {
      artwork: "ordmarke",
      title: "Wordmark",
      label: "Om wordmarket",
      text: `Gräsrot 360-wordmarket består av ${club.words ? `${club.words.caps} och ${club.words.script}` : "föreningens namn"}, rutbandet i föreningens färger och märket i en färg.`,
      note: FONT_CHECK.text,
    },
  ];
  const checks = Object.fromEntries(
    await Promise.all(artworks.flatMap(({ artwork }) => VARIANTS.map(async (v) => [`${artwork}-${v}`, ((await printChecks(id, artwork, v)) ?? []).filter((c) => c.text !== set.quality.note && c.text !== FONT_CHECK.text)] as const))),
  );
  const quality: Check["level"] = set.quality.ready ? (set.quality.kind === "vektor" ? "ok" : "varning") : "stopp";
  const [hero, shop] = await Promise.all([heroImage(id), shopProducts(id)]);
  if (!shop) notFound();
  const { products, featured } = shop;
  const base = `/api/v1/newwave/grasrot/${id}`;
  const at = GRASROT_CLUBS.findIndex((c) => c.id === id);
  const [prev, next] = [GRASROT_CLUBS[(at + GRASROT_CLUBS.length - 1) % GRASROT_CLUBS.length], GRASROT_CLUBS[(at + 1) % GRASROT_CLUBS.length]];

  const marken = (list: typeof artworks) =>
    list.map(({ artwork, title, note }) => (
      <Del key={artwork} id={artwork} title={title}>
        {note ? <Varning>{note}</Varning> : null}
        <ul className="mt-4 grid gap-2.5 md:grid-cols-3">
          {VARIANTS.map((v) => (
            <Tile key={v} id={id} name={club.name} artwork={artwork} variant={v} checks={checks[`${artwork}-${v}`]} />
          ))}
        </ul>
      </Del>
    ));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Gräsrot 360" titel={club.name} />

      <div className="grid gap-[14px] md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="m-stor flex flex-col justify-between gap-6 p-6">
          <div>
            <p className="m-oga-utan">Hela leveransen</p>
            <p className="mt-4 text-[22px] font-extrabold leading-tight tracking-[-0.03em]">Ett paket med allt</p>
            <p className="m-dam mt-1">{FILE_SET.length} tryckfiler · kulörer · webbshop · herobild · sociala medier · produktion</p>
          </div>
          <PackageDownload href={fileHref(id, "paket.zip")} name={`${id}-grasrot-360.zip`} />
        </div>
        <section className="m-kort px-6 pb-3 pt-[22px]" aria-label="Föreningen">
          <dl className="m-uppgifter">
            <div className="border-t-0 pt-0">
              <dt>Ort</dt>
              <dd>
                {club.city} · {club.sport}
              </dd>
            </div>
            <div>
              <dt>Märket</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span className={`m-marke ${NIVA[quality]}`}>{quality === "ok" ? "Vektorfil" : quality === "varning" ? "Granska" : "Original behövs"}</span>
                <span>{set.quality.note}</span>
              </dd>
            </div>
            <div>
              <dt>Källa</dt>
              <dd>{club.source.from}</dd>
            </div>
          </dl>
        </section>
      </div>

      <nav aria-label="Leveransen" className="m-val">
        {SECTIONS.map(([anchor, label]) => (
          <a key={anchor} href={`#${anchor}`}>
            {label}
          </a>
        ))}
      </nav>

      {marken(artworks.slice(0, 1))}

      <Del id="kulorer" title="Kulörer" slut={<span className="m-antal">{inks.length}</span>}>
        <ul className="-mx-6 -mb-6 mt-3">
          {inks.map((i) => (
            <li key={i.hex} className="m-rad grid-cols-[36px_minmax(0,1fr)] gap-y-1 py-3 sm:grid-cols-[36px_minmax(0,1fr)_auto]">
              <span className="h-9 w-9 rounded-[10px] shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: i.hex }} aria-hidden />
              <div className="min-w-0">
                <p className="font-semibold">
                  {i.pantone} <span className="font-[family-name:var(--m-mono)] text-[12px] font-normal text-[var(--m-muted)]">· {i.hex} · CMYK {i.cmyk.join("/")}</span>
                </p>
                {i.note ? <p className="mt-0.5 text-[13px] text-[var(--m-orange)]">{i.note}</p> : null}
              </div>
              <span className="m-marke col-start-2 sm:col-start-3">{inkSource(club, i.source)}</span>
            </li>
          ))}
        </ul>
      </Del>

      {marken(artworks.slice(1))}

      <Del id="webbshop" title="Webbshop" slut={<span className="m-etikett">BILAGA 2</span>}>
        <GrasrotShop id={id} products={products} featured={featured} />
      </Del>

      <Del
        id="herobild"
        title="Herobild"
        slut={
          <a href={`${base}/herobild.jpg?dl=1`} className="m-knapp-tyst m-liten">
            Ladda ner · 1920 × 1080
          </a>
        }
      >
        <a href={`${base}/herobild.jpg`} target="_blank" rel="noreferrer" className="m-bild relative mt-4 aspect-video">
          <img src={`${base}/herobild.jpg`} alt={`${club.name}s produkter på klubbstugans veranda`} className="absolute inset-0" />
          <span className="absolute bottom-3 left-3 rounded-[var(--m-r-pill)] bg-[var(--m-ink)]/70 px-2.5 py-1 text-[11.5px] font-semibold text-[var(--m-on-ink)]">AI-genererad bild</span>
        </a>
        {hero ? (
          <p className="m-dam mt-3">
            {GRASROT_PRODUCTS.filter((p) => p.id !== "halsduk" && hero.info.colors[p.id])
              .map((p) => `${p.short} i ${colorSv(hero.info.colors[p.id]).toLowerCase()}`)
              .join(" · ")}
          </p>
        ) : null}
      </Del>

      <Del
        id="sociala-medier"
        title="Sociala medier"
        slut={
          <a href={`${base}/bildtexter.txt?dl=1`} className="m-knapp-tyst m-liten">
            Bildtexterna · TXT
          </a>
        }
      >
        {(Object.keys(SOCIAL_FORMATS) as SocialFormat[]).map((f) => (
          <div key={f} className="mt-5">
            <p className="m-oga-utan">
              {SOCIAL_FORMATS[f].label} · {SOCIAL_FORMATS[f].w} × {SOCIAL_FORMATS[f].h}
            </p>
            <ul className={`mt-2.5 grid gap-2 ${f === "feed" ? "grid-cols-3 md:grid-cols-6" : "grid-cols-3 sm:grid-cols-6"}`}>
              {SOCIAL_SLIDES.map((name, n) => (
                <li key={name} className="min-w-0">
                  <a href={`${base}/social-${f}-${name}.jpg`} target="_blank" rel="noreferrer" className={`m-bild relative shadow-[inset_0_0_0_1px_var(--m-line)] ${f === "feed" ? "aspect-[4/5]" : "aspect-[9/16]"}`} aria-label={`Öppna ${name} (${SOCIAL_FORMATS[f].label})`}>
                    <img src={`${base}/social-${f}-${name}.jpg`} alt="" loading="lazy" className="absolute inset-0" />
                    {n === 0 ? <span className="absolute bottom-1.5 left-1.5 rounded-[var(--m-r-pill)] bg-[var(--m-ink)]/70 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m-on-ink)]">AI-genererad</span> : null}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="m-oga-utan mt-6">Bildtexter</p>
        <ol className="-mx-6 -mb-6 mt-2.5">
          {captions(club).map((c, i) => (
            <li key={c.slide} className="m-rad grid-cols-[28px_minmax(0,1fr)_auto] items-start py-3.5">
              <span className="m-oga-utan pt-1">{String(i + 1).padStart(2, "0")}</span>
              <p className="min-w-0 text-[14px] leading-relaxed">{c.text}</p>
              <CopyButton text={c.text} />
            </li>
          ))}
        </ol>
      </Del>

      <Del
        id="produktion"
        title="Produktionsunderlag"
        slut={
          <a href={`${base}/produktionsorder.csv?dl=1`} className="m-knapp-tyst m-liten">
            Produktionsorder · CSV
          </a>
        }
      >
        <ul className="-mx-6 -mb-6 mt-3">
          {products.map((p) => (
            <li key={p.id} className="m-rad grid-cols-[minmax(0,1fr)_auto]">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{p.short}</span>
                <span className="m-dam block truncate">
                  {p.supplier} · {p.files.length} filer
                </span>
              </span>
              <a href={`${base}/produktionsblad-${p.id}.pdf?dl=1`} className={link}>
                Produktionsblad
              </a>
            </li>
          ))}
        </ul>
      </Del>

      <nav aria-label="Föreningarna" className="mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <Link href={`/newwave/craft/grasrot/${prev.id}`} className="m-knapp-tyst m-liten min-w-0 justify-self-start">
          <span className="truncate">← {prev.name}</span>
        </Link>
        <Link href="/newwave/craft/grasrot" className="m-lank text-[var(--m-muted)]">
          Alla föreningar
        </Link>
        <Link href={`/newwave/craft/grasrot/${next.id}`} className="m-knapp m-liten min-w-0 justify-self-end">
          <span className="truncate">{next.name} →</span>
        </Link>
      </nav>
    </div>
  );
}
