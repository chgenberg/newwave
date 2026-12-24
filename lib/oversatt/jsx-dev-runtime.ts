/** Som jsx-runtime.ts, för utvecklingsläget. */
import { Fragment, type JSXSource, jsxDEV as jd } from "react/jsx-dev-runtime";
import { pa } from "./element";

export type { JSX } from "react/jsx-dev-runtime";
export { Fragment };
export const jsxDEV = (type: React.ElementType, props: unknown, key: React.Key | undefined, isStatic: boolean, source?: JSXSource, self?: unknown) => jd(type, pa(type, props), key, isStatic, source, self);
