/**
 * All JSX i koden går hit (jsxImportSource i tsconfig.json) och vidare till React. På svenska är det Reacts egen
 * funktion och inget annat; på norska, danska och tyska översätts texten på vägen (element.ts, motor.ts).
 */
import { Fragment, jsx as j, jsxs as js } from "react/jsx-runtime";
import { pa } from "./element";

export type { JSX } from "react/jsx-runtime";
export { Fragment };
export const jsx: typeof j = (type, props, key) => j(type, pa(type, props), key);
export const jsxs: typeof js = (type, props, key) => js(type, pa(type, props), key);
