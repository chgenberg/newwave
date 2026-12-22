import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { mapp, rot } from "./egendata";

/** Klubbregistret ur utvecklarens datamapp, länkat in i provens egen, för tester som raderar men behöver en riktig klubb. */
const klubbar = path.join(".data", "newwave", "clubs");
if (existsSync(path.join(rot, klubbar))) {
  mkdirSync(path.join(mapp, ".data", "newwave"), { recursive: true });
  symlinkSync(path.join(rot, klubbar), path.join(mapp, klubbar));
}
