/**
 * Sidans huvud (mallen): den lilla raden med strecket (gruppen eller dagen) över den stora rubriken, och sidans knappar
 * nere till höger. Lika högt med och utan knappar, så att det som står under börjar på samma ställe på varje sida.
 * Ingen ingress: det sidan gör syns på det som står på den. `oga` kan vara en länk, t.ex. tillbaka till listan sidan
 * hör till.
 */
export function Sidhuvud({ oga, titel, children }: { oga?: React.ReactNode; titel: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="m-huvud">
      <div>
        <p className="m-oga" style={oga ? undefined : { visibility: "hidden" }}>
          {oga || "–"}
        </p>
        <h1 className="m-rubrik">{titel}</h1>
      </div>
      {children ? <div className="m-knappar">{children}</div> : null}
    </header>
  );
}

/** Ett kort med en rubrik och något till höger om den (ett antal, en länk), och listan eller innehållet under. */
export function Kort({ rubrik, slut, children, className = "" }: { rubrik?: React.ReactNode; slut?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`m-kort m-lista ${className}`}>
      {rubrik ? (
        <div className="m-list-huvud">
          <h2 className="m-rubrik2">{rubrik}</h2>
          {slut}
        </div>
      ) : null}
      {children}
    </section>
  );
}
