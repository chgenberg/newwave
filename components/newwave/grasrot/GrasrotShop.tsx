"use client";

import { useState } from "react";
import type { ShopProduct } from "@/lib/newwave/grasrot/shop";
import { grasrotBase, mockupSrc } from "@/lib/newwave/grasrot/urls";
import { ProductStage, Swatches } from "./ProductStage";

const link = "m-lank underline decoration-[var(--m-line-2)] underline-offset-4 hover:decoration-[var(--m-ink)]";

/** Bilaga 2 som New Wave Group granskar den: produkten i 3D eller som foto i varje färg, med tryckytor och produktionsfiler. */
export function GrasrotShop({ id, products, featured }: { id: string; products: ShopProduct[]; featured: Record<string, string> }) {
  const [pi, setPi] = useState(0);
  const product = products[pi];
  const [colors, setColors] = useState<Record<string, string>>(featured);
  const color = product.colors.find((c) => c.id === colors[product.id]) ?? product.colors[0];
  const design = product.designs[color.id];
  const base = grasrotBase(id);
  const mockup = mockupSrc(id, product.id, color.id);

  return (
    <div className="mt-4">
      <div role="tablist" aria-label="Produkter" className="m-filter max-w-full">
        {products.map((p, i) => (
          <button key={p.id} type="button" role="tab" aria-selected={i === pi} onClick={() => setPi(i)}>
            {p.short}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-6 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <ProductStage id={id} product={product} color={color} design={design} className="rounded-[var(--m-r-sm)]" />

        <div className="min-w-0">
          <p className="m-rubrik2">{product.short}</p>
          <p className="m-dam mt-0.5">
            {product.name} · {product.supplier}
            {product.article ? ` · ${product.article}` : ""}
            {product.url ? (
              <>
                {" · "}
                <a href={product.url} target="_blank" rel="noreferrer" className={link}>
                  Leverantören
                </a>
              </>
            ) : null}
          </p>

          <p className="m-oga-utan mt-5">Färg · {color.name}</p>
          <Swatches product={product} color={color} onPick={(c) => setColors({ ...colors, [product.id]: c })} />

          <div className="mt-5 rounded-[var(--m-r-sm)] bg-[var(--m-tint)] px-4 py-3.5 text-[14px]">
            <p className="font-semibold">{design.label}</p>
            <p className="mt-0.5 text-[var(--m-muted)]">
              {design.methodText} · {design.zoneLabel} · {design.widthMm} × {design.heightMm} mm
            </p>
          </div>

          <table className="mt-5 w-full text-[13px]">
            <caption className="m-oga-utan mb-2 text-left">Tryckytor · Bilaga 2</caption>
            <tbody>
              {product.zones.map((z) => (
                <tr key={z.label} className="border-t border-[var(--m-line)]">
                  <th scope="row" className="py-2 pr-2 text-left font-semibold">
                    {z.label}
                  </th>
                  <td className="whitespace-nowrap py-2 pr-2 text-[var(--m-muted)]">{z.size}</td>
                  <td className="py-2 text-right text-[var(--m-muted)]" style={{ fontVariantNumeric: "normal" }}>
                    {z.methods}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="m-oga-utan mt-5">Filer</p>
          <ul className="mt-2 flex flex-col gap-1.5 text-[13.5px]">
            {product.files.map((f) => (
              <li key={f} className="min-w-0 truncate">
                <a href={`${base}/${f}?dl=1`} className={`${link} font-[family-name:var(--m-mono)] text-[12.5px] font-medium`}>
                  {f}
                </a>
              </li>
            ))}
            <li>
              <a href={`${mockup}?dl=1`} className={link}>
                Produktbild i {color.name} (JPG)
              </a>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
