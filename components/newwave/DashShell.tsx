import type { PortalId } from "@/lib/newwave/hub";
import type { NavItem } from "./DashNav";
import { HelpButton } from "./Help";
import { DashRam, type KontoInfo } from "./mall/DashRam";
import type { MenyDel } from "./mall/meny";

type Props = {
  portal: PortalId;
  base: string;
  /** Översiktens adress, om den inte är `base`. */
  home?: string;
  /** Menyns val i en lista; `meny` ersätter dem med grupper. */
  items: NavItem[];
  /** Menyn med grupper (mallen). Utan den blir `items` en lista. */
  meny?: MenyDel[];
  label: string;
  title: string;
  subtitle?: string;
  logo?: { src: string; width: number; height: number };
  /** Undersidor som räknas till översikten, t.ex. "godkann". */
  overview?: string[];
  badge?: number;
  badges?: Record<string, number>;
  cta?: { href: string; label: string; icon?: string };
  /** En knapp till samma flöde i demoläget, bredvid huvudknappen. */
  demo?: { href: string; label: string };
  /** Namnet i menyns märke, om det inte är `title` (t.ex. bolaget man arbetar i). */
  etikett?: string;
  /** Den inloggade användaren (lib/konto), nederst i menyn. */
  konto?: KontoInfo;
  /** Innehållets största bredd i px. */
  width?: number;
  /** Utan ingångarna och hjälpen: en dashboard för ett enda flöde. */
  enkel?: boolean;
  children: React.ReactNode;
};

/** Dashboardens skal (mallen, globals.css): menyn till vänster, raden överst och sidan. */
export function DashShell({ portal, base, home = base, items, meny, label, title, logo, overview, badge, badges, cta, demo, etikett, konto, width = 1120, enkel = false, children }: Props) {
  const lista: MenyDel[] = meny ?? items.map((i) => ({ href: i.href, label: i.label, icon: i.icon, antal: badges?.[i.href] ?? (i.href === home ? badge : undefined) }));
  return (
    <>
      <DashRam marke={{ title: etikett ?? title, logo }} meny={lista} base={base} home={home} overview={overview} label={label} cta={cta} tysta={demo ? [demo] : []} konto={konto} enkel={enkel} width={width}>
        {children}
      </DashRam>
      {enkel ? null : <HelpButton portal={portal} knapp={false} />}
    </>
  );
}
