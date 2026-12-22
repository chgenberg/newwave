import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * En egen, tom datamapp för tester som skriver och raderar i `.data`: processen flyttas till en tillfällig mapp där allt
 * i projektet är länkat, utom `.data`. Utvecklarens egna filer kan alltså aldrig försvinna av en testkörning.
 *
 * Importera filen allra först, före allt som räknar ut en sökväg ur `process.cwd()`.
 */

export const rot = process.cwd();
export const mapp = realpathSync(mkdtempSync(path.join(tmpdir(), "nextwave-prov-")));
for (const namn of readdirSync(rot)) if (namn !== ".data") symlinkSync(path.join(rot, namn), path.join(mapp, namn));
mkdirSync(path.join(mapp, ".data"));
process.chdir(mapp);
process.on("exit", () => {
  process.chdir(rot);
  rmSync(mapp, { recursive: true, force: true });
});
