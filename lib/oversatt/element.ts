import Image from "next/image";
import Link from "next/link";
import { Fragment } from "react";
import type { Oversattare } from "./motor";
import { oversattare } from "./nu";

/** Attributen som läses upp eller visas. Allt annat (value, name, href …) är data och rörs inte. */
const ATTRIBUT = ["title", "alt", "placeholder", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext"] as const;
/** Här står kod, inte text. */
const KOD = new Set(["script", "style", "code", "pre", "kbd", "samp"]);
const MOTION = Symbol.for("motionComponentSymbol");

/**
 * Våra egna komponenter ritar till sist vanliga element, och det är där texten översätts. Komponenter ur paketen är
 * redan byggda och går inte genom den här koden: deras text översätts på väg in.
 */
const ritar = (type: unknown) =>
  typeof type === "string" || type === Fragment || type === Link || type === Image || (type !== null && (typeof type === "object" || typeof type === "function") && MOTION in (type as object));

type Props = Record<string, unknown> & { children?: unknown };

function andra(type: unknown, props: Props, o: Oversattare): Props {
  if (typeof type === "string" && KOD.has(type)) return props;
  // translate="no": namn och texter som någon annan har skrivit.
  if (props.translate === "no") return props;
  let ny: Props | undefined;
  const satt = (k: string, v: unknown) => ((ny ??= { ...props })[k] = v);
  for (const a of ATTRIBUT) {
    const v = props[a];
    if (typeof v !== "string") continue;
    const t = o.text(v);
    if (t !== v) satt(a, t);
  }
  if ((type === "optgroup" || type === "option" || type === "track") && typeof props.label === "string") {
    const t = o.text(props.label);
    if (t !== props.label) satt("label", t);
  }
  const c = props.children;
  // Ett textfälts innehåll är det någon skriver.
  if (type !== "textarea" && c !== undefined && c !== null) {
    const t = typeof c === "string" ? o.text(c) : Array.isArray(c) ? o.barn(c) : c;
    if (t !== c) {
      satt("children", t);
      // Ett val utan value skickar sin text: värdet ska vara detsamma på alla språk.
      if (type === "option" && props.value === undefined) satt("value", Array.isArray(c) ? c.join("") : c);
    }
  }
  return ny ?? props;
}

/** Egenskaperna så som de ritas på sidans språk. På svenska är de orörda. */
export function pa<P>(type: unknown, props: P): P {
  if (!ritar(type)) return props;
  const o = oversattare();
  return o ? (andra(type, props as Props, o) as P) : props;
}
