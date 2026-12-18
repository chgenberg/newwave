"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { shopUrl, type Reseller } from "@/lib/newwave/reseller";
import { withDemo } from "@/lib/newwave/workspaceId";
import { TestAsCustomer } from "./ShopClient";

/**
 * Allt återförsäljaren behöver för att få ut butiken till sina företagskunder: länk, QR-kod, ett färdigt mejl och att
 * prova själv. Besökarens demomiljö följer med i länken (`ws`), så att en mobil som skannar QR-koden ser samma butik.
 */
export function ResellerShare({ shop, ws }: { shop: Pick<Reseller, "slug" | "name" | "texts">; ws: string | null }) {
  const name = shop.texts.shopName || shop.name;
  const path = shopUrl(shop);
  const mail = {
    subject: `Designa era profilprodukter själva hos ${name}`,
    body: (url: string) => `Hej!\n\nNu kan ni göra era profilprodukter själva i vår webbshop. Ladda upp loggan, se den på produkterna i 3D och beställ direkt:\n${url}\n\nVänliga hälsningar\n${name}`,
  };
  const [shared, setShared] = useState(path);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState<"" | "link" | "mail">("");

  useEffect(() => {
    const full = new URL(withDemo(path, ws), window.location.origin).href;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adressen finns först i webbläsaren
    setShared(full);
    QRCode.toDataURL(full, { margin: 1, width: 480, errorCorrectionLevel: "M" })
      .then(setQr)
      .catch(() => setQr(""));
  }, [path, ws]);

  const copy = (text: string, what: "link" | "mail") => {
    navigator.clipboard?.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(""), 1600);
  };
  const body = mail.body(shared);

  return (
    <div className="grid gap-[14px] sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="m-kort min-w-0 p-6">
        <p className="m-oga">Länk till butiken</p>
        <p className="mt-3 break-all text-[15px] font-semibold">{shared}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => copy(shared, "link")} className="m-knapp m-liten">
            {copied === "link" ? "Kopierad" : "Kopiera länken"}
          </button>
          <TestAsCustomer slug={shop.slug} className="m-knapp-tyst m-liten" />
        </div>
        <div className="mt-6 border-t border-[var(--m-line)] pt-5">
          <p className="m-oga-utan">Färdigt mejl till kunderna</p>
          <p className="mt-2 line-clamp-3 whitespace-pre-line text-[13.5px] leading-relaxed text-[var(--m-muted)]">{body}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={`mailto:?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(body)}`} className="m-knapp-tyst m-liten">
              Öppna i mejlen
            </a>
            <button type="button" onClick={() => copy(body, "mail")} className="m-knapp-tyst m-liten">
              {copied === "mail" ? "Kopierat" : "Kopiera texten"}
            </button>
          </div>
        </div>
      </div>
      <div className="m-kort flex flex-row items-center gap-4 p-5 sm:w-[184px] sm:flex-col sm:items-stretch">
        {qr ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt={`QR-kod till ${name}`} className="aspect-square w-28 shrink-0 sm:w-full" />
        ) : (
          <span className="m-vanta aspect-square w-28 shrink-0 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] sm:w-full" />
        )}
        <div className="min-w-0">
          <p className="m-oga-utan">QR-kod</p>
          {qr ? (
            <a href={qr} download={`${name.toLowerCase().replace(/[^a-z0-9åäö]+/g, "-")}-qr.png`} className="m-knapp-tyst m-liten mt-2">
              Ladda ner
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
