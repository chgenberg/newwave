"use client";

import { useEffect, useState } from "react";
import { colorFrom, hexToRgb, rgbText, type Rgb } from "@/lib/newwave/clubColor";

/**
 * Klubbens profil i klubbregistrets ruta (Christopher 7 december 2026): egna färger när de skrapade inte stämmer, och en
 * egen instruktion till halsduksagenten och klubbagenten (`lib/newwave/clubProfile.ts`). En färg ändras med färgskalan
 * eller genom att skriva hex eller RGB; den sparas som hex och API:et ger den också som RGB. Utan profil använder
 * agenterna de skrapade färgerna och standardtonen, som förut.
 *
 * Bildstilen (lib/newwave/clubStyle.ts): hur klubbens egna bilder ser ut, läst ur klubbens webbplats, och var
 * klubbflödet fotograferar klubben (efter sporten). En egen bildstil ersätter den analyserade.
 */

type Analys = { stil: string; beskrivning: string; farger: string[]; kvalitet: "bra" | "svag"; bilder: number; metod?: "ai" | "beraknad"; at: string };
type Profile = { colors: { hex: string; rgb: Rgb }[] | null; prompt: string | null; bildstil?: string | null; analys?: Analys | null; plats?: string; updatedAt: string | null };

const API = "/api/v1/newwave/klubbprofil";
const MAX = 5;
const PROMPT_MAX = 1500;
const BILDSTIL_MAX = 800;
const STANDARD = "Varm, stolt och lokal förening – glimten i ögat, aldrig kaxig mot andra klubbar.";

export function ClubProfileEditor({ id, scraped }: { id: string; scraped: string[] }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [colors, setColors] = useState<string[]>([]);
  const [typed, setTyped] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [bildstil, setBildstil] = useState("");
  const [open, setOpen] = useState<"" | "colors" | "prompt" | "bildstil">("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void fetch(`${API}/${id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: Profile | null) => live && p && setProfile(p));
    return () => {
      live = false;
    };
  }, [id]);

  const own = profile?.colors?.map((c) => c.hex) ?? null;
  const shown = own ?? scraped.map((h) => colorFrom(h)).filter((h): h is string => !!h).slice(0, MAX);

  const startColors = () => {
    const start = shown.length ? shown : ["#111111"];
    setColors(start);
    setTyped(start);
    setNote(null);
    setOpen("colors");
  };
  const startPrompt = () => {
    setPrompt(profile?.prompt ?? "");
    setNote(null);
    setOpen("prompt");
  };
  const startBildstil = () => {
    setBildstil(profile?.bildstil ?? profile?.analys?.stil ?? "");
    setNote(null);
    setOpen("bildstil");
  };
  const setAt = (i: number, hex: string) => {
    setColors((cs) => cs.map((c, j) => (j === i ? hex : c)));
    setTyped((ts) => ts.map((t, j) => (j === i ? hex : t)));
  };

  const save = async (patch: { colors?: string[] | null; prompt?: string | null; bildstil?: string | null }, done: string) => {
    setBusy(true);
    setNote(null);
    const res = await fetch(`${API}/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as (Profile & { error?: string }) | null;
    setBusy(false);
    if (!res?.ok || !body) return setNote({ ok: false, text: body?.error ?? "Det gick inte att spara. Försök igen." });
    setProfile(body);
    setOpen("");
    setNote({ ok: true, text: done });
  };

  const badAt = typed.findIndex((t) => !colorFrom(t));

  return (
    <section className="mt-6" data-shot="klubbregistret-profil">
      <h3 className="nw-mono mb-2.5 text-[11px] uppercase tracking-[0.08em] text-[#6F6B63]">För agenterna</h3>
      <p className="mb-3 text-[12.5px] leading-relaxed text-[#6F6B63]">Halsduksagenten, klubbagenten och klubbflödets bilder följer det som står här.</p>

      {/* Färgerna */}
      <div className="rounded-2xl bg-[#F7F6F3] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-medium">{own ? "Klubbens färger" : "Färgerna från webbplatsen"}</p>
          {open !== "colors" && (
            <button type="button" onClick={startColors} className="inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] transition hover:shadow-[inset_0_0_0_1px_rgba(17,17,17,0.4)]">
              Ändra färger
            </button>
          )}
        </div>
        {open !== "colors" ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {shown.map((hex) => (
              <div key={hex} className="text-left">
                <span className="block h-10 w-10 rounded-xl shadow-[inset_0_0_0_1px_rgba(17,17,17,0.1)]" style={{ background: hex }} />
                <span className="nw-mono mt-1 block text-[10.5px]">{hex}</span>
                <span className="nw-mono block text-[10px] text-[#8A867E]">{rgbText(hexToRgb(hex)).replace("rgb", "")}</span>
              </div>
            ))}
            {shown.length === 0 && <p className="text-[12.5px] text-[#8A867E]">Inga färger hittades.</p>}
          </div>
        ) : (
          <div className="mt-3 grid gap-2.5">
            {colors.map((hex, i) => (
              <div key={i} className="flex items-center gap-2.5">
                {/* Färgskalan: webbläsarens egen väljare, öppnas med ett klick på rutan. */}
                <label className="relative block h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-xl shadow-[inset_0_0_0_1px_rgba(17,17,17,0.15)]" style={{ background: colorFrom(typed[i] ?? "") ?? hex }} title="Välj färg på skalan">
                  <input type="color" value={colorFrom(typed[i] ?? "")?.toLowerCase() ?? hex.toLowerCase()} onChange={(e) => setAt(i, e.target.value.toUpperCase())} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={`Färg ${i + 1} på skalan`} />
                </label>
                <div className="min-w-0 flex-1">
                  <input
                    value={typed[i] ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      setTyped((ts) => ts.map((t, j) => (j === i ? v : t)));
                      const c = colorFrom(v);
                      if (c) setColors((cs) => cs.map((x, j) => (j === i ? c : x)));
                    }}
                    aria-label={`Färg ${i + 1}, hex eller RGB`}
                    placeholder="#1A2B3C eller 26, 43, 60"
                    className={`nw-mono h-9 w-full rounded-lg bg-white px-2.5 text-[12.5px] outline-none shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] focus:shadow-[inset_0_0_0_1.5px_#111] ${colorFrom(typed[i] ?? "") ? "" : "text-[#B3261E]"}`}
                  />
                  <span className="nw-mono mt-0.5 block text-[10.5px] text-[#8A867E]">{colorFrom(typed[i] ?? "") ? rgbText(hexToRgb(colorFrom(typed[i] ?? "")!)) : "Ingen färg än"}</span>
                </div>
                <button type="button" onClick={() => { setColors((cs) => cs.filter((_, j) => j !== i)); setTyped((ts) => ts.filter((_, j) => j !== i)); }} disabled={colors.length <= 1} aria-label={`Ta bort färg ${i + 1}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[16px] text-[#6F6B63] transition hover:bg-white disabled:opacity-30">
                  ×
                </button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {colors.length < MAX && (
                <button type="button" onClick={() => { setColors((cs) => [...cs, "#FFFFFF"]); setTyped((ts) => [...ts, "#FFFFFF"]); }} className="inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] transition hover:shadow-[inset_0_0_0_1px_rgba(17,17,17,0.4)]">
                  + Färg
                </button>
              )}
              <span className="flex-1" />
              <button type="button" onClick={() => setOpen("")} className="inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium text-[#6F6B63] transition hover:text-[#111]">
                Avbryt
              </button>
              <button type="button" disabled={busy || badAt >= 0} onClick={() => void save({ colors }, "Färgerna är sparade. Agenterna använder dem från nästa körning.")} className="inline-flex h-8 items-center rounded-full bg-[#111] px-3.5 text-[12.5px] font-medium text-white transition hover:bg-[#333] disabled:opacity-40" data-shot="klubbregistret-profil-spara-farger">
                {busy ? "Sparar …" : "Spara färgerna"}
              </button>
            </div>
            {own && (
              <button type="button" disabled={busy} onClick={() => void save({ colors: null }, "Agenterna använder färgerna från webbplatsen igen.")} className="justify-self-start text-[12px] text-[#6F6B63] underline underline-offset-2 hover:text-[#111]">
                Gå tillbaka till färgerna från webbplatsen
              </button>
            )}
          </div>
        )}
      </div>

      {/* Instruktionen */}
      <div className="mt-2.5 rounded-2xl bg-[#F7F6F3] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-medium">{profile?.prompt ? "Klubbens egen ton" : "Standardtonen"}</p>
          {open !== "prompt" && (
            <button type="button" onClick={startPrompt} className="inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] transition hover:shadow-[inset_0_0_0_1px_rgba(17,17,17,0.4)]">
              {profile?.prompt ? "Ändra" : "Skriv egen"}
            </button>
          )}
        </div>
        {open !== "prompt" ? (
          <p className="mt-1.5 whitespace-pre-line text-[12.5px] leading-relaxed text-[#4A4740]">{profile?.prompt ?? STANDARD}</p>
        ) : (
          <div className="mt-2.5 grid gap-2">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value.slice(0, PROMPT_MAX))}
              rows={5}
              aria-label="Klubbens egen instruktion till agenterna"
              placeholder={`Till exempel hur klubben låter i sina sociala medier. Standard: ${STANDARD}`}
              className="w-full resize-y rounded-xl bg-white p-2.5 text-[13px] leading-relaxed outline-none shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] focus:shadow-[inset_0_0_0_1.5px_#111]"
              data-shot="klubbregistret-profil-prompt"
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="nw-mono text-[10.5px] text-[#8A867E]">
                {prompt.length} / {PROMPT_MAX}
              </span>
              <span className="flex-1" />
              <button type="button" onClick={() => setOpen("")} className="inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium text-[#6F6B63] transition hover:text-[#111]">
                Avbryt
              </button>
              <button type="button" disabled={busy} onClick={() => void save({ prompt: prompt.trim() || null }, prompt.trim() ? "Instruktionen är sparad. Agenterna följer den från nästa körning." : "Agenterna använder standardtonen igen.")} className="inline-flex h-8 items-center rounded-full bg-[#111] px-3.5 text-[12.5px] font-medium text-white transition hover:bg-[#333] disabled:opacity-40" data-shot="klubbregistret-profil-spara-prompt">
                {busy ? "Sparar …" : "Spara"}
              </button>
            </div>
            {profile?.prompt && (
              <button type="button" disabled={busy} onClick={() => void save({ prompt: null }, "Agenterna använder standardtonen igen.")} className="justify-self-start text-[12px] text-[#6F6B63] underline underline-offset-2 hover:text-[#111]">
                Använd standardtonen igen
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bildstilen i klubbflödets foton */}
      <div className="mt-2.5 rounded-2xl bg-[#F7F6F3] p-3" data-shot="klubbregistret-profil-bildstil">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-medium">{profile?.bildstil ? "Klubbens egen bildstil" : "Bildstil från webbplatsen"}</p>
          {open !== "bildstil" && profile && (
            <button type="button" onClick={startBildstil} className="inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] transition hover:shadow-[inset_0_0_0_1px_rgba(17,17,17,0.4)]">
              {profile.bildstil ? "Ändra" : "Skriv egen"}
            </button>
          )}
        </div>
        {profile?.plats && (
          <p className="mt-1.5 text-[12.5px] text-[#4A4740]">
            <span className="text-[#8A867E]">Miljö i bilderna:</span> {profile.plats}
          </p>
        )}
        {open !== "bildstil" ? (
          profile?.bildstil ? (
            <p className="mt-1.5 whitespace-pre-line text-[12.5px] leading-relaxed text-[#4A4740]">{profile.bildstil}</p>
          ) : profile?.analys ? (
            <>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#4A4740]">{profile.analys.beskrivning}</p>
              {profile.analys.farger.length > 0 && (
                <div className="mt-2 flex gap-1.5">
                  {profile.analys.farger.map((hex) => (
                    <span key={hex} title={hex} className="block h-5 w-5 rounded-md shadow-[inset_0_0_0_1px_rgba(17,17,17,0.1)]" style={{ background: hex }} />
                  ))}
                </div>
              )}
              <details className="mt-2">
                <summary className="cursor-pointer text-[12px] text-[#6F6B63] hover:text-[#111]">Prompten till bildmodellen</summary>
                <p className="nw-mono mt-1.5 text-[11px] leading-relaxed text-[#4A4740]">{profile.analys.stil}</p>
              </details>
              <p className="nw-mono mt-1.5 text-[10.5px] text-[#8A867E]">
                {profile.analys.bilder ? `Ur ${profile.analys.bilder} ${profile.analys.bilder === 1 ? "bild" : "bilder"} från klubbens webbplats` : "Ur klubbens färger (inga bilder hittades)"}
                {profile.analys.metod === "beraknad" ? " · uträknad ur bilderna" : " · skriven av bildmodellen"}
                {profile.analys.kvalitet === "svag" ? " · bilderna säger lite om klubben – läs igenom" : ""}
              </p>
            </>
          ) : (
            <p className="mt-1.5 text-[12.5px] text-[#8A867E]">Ingen bildstil än. Bilderna tas i sportens miljö med klubbens färger.</p>
          )
        ) : (
          <div className="mt-2.5 grid gap-2">
            <textarea
              value={bildstil}
              onChange={(e) => setBildstil(e.target.value.slice(0, BILDSTIL_MAX))}
              rows={5}
              aria-label="Klubbens egen bildstil"
              placeholder="Ljuset, färgerna och stämningen i klubbens bilder – inte platsen, den följer sporten."
              className="w-full resize-y rounded-xl bg-white p-2.5 text-[13px] leading-relaxed outline-none shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] focus:shadow-[inset_0_0_0_1.5px_#111]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="nw-mono text-[10.5px] text-[#8A867E]">
                {bildstil.length} / {BILDSTIL_MAX}
              </span>
              <span className="flex-1" />
              <button type="button" onClick={() => setOpen("")} className="inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium text-[#6F6B63] transition hover:text-[#111]">
                Avbryt
              </button>
              <button type="button" disabled={busy} onClick={() => void save({ bildstil: bildstil.trim() && bildstil.trim() !== profile?.analys?.stil ? bildstil.trim() : null }, bildstil.trim() && bildstil.trim() !== profile?.analys?.stil ? "Bildstilen är sparad. Klubbflödets nya bilder följer den." : "Bilderna följer bildstilen från webbplatsen igen.")} className="inline-flex h-8 items-center rounded-full bg-[#111] px-3.5 text-[12.5px] font-medium text-white transition hover:bg-[#333] disabled:opacity-40">
                {busy ? "Sparar …" : "Spara"}
              </button>
            </div>
            {profile?.bildstil && (
              <button type="button" disabled={busy} onClick={() => void save({ bildstil: null }, "Bilderna följer bildstilen från webbplatsen igen.")} className="justify-self-start text-[12px] text-[#6F6B63] underline underline-offset-2 hover:text-[#111]">
                Använd bildstilen från webbplatsen igen
              </button>
            )}
          </div>
        )}
      </div>

      {note && (
        <p role={note.ok ? "status" : "alert"} className={`mt-2 text-[12.5px] ${note.ok ? "text-[#4A4740]" : "text-[#B3261E]"}`}>
          {note.text}
        </p>
      )}
    </section>
  );
}
