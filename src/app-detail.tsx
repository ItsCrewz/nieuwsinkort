import { useState } from "react";
import { lazyHerstel } from "./foutgrens";
import { laadStijlen } from "./stijlen";
import type { KaartVariant } from "./kaartdoel";

let detailModule: typeof import("./detail") | undefined;
let detailBelofte: Promise<typeof import("./detail")> | undefined;
export const laadDetail = () => detailBelofte ??= Promise.all([import("./detail"), laadStijlen()]).then(([m]) => (detailModule = m), (e) => { detailBelofte = undefined; throw e; });
/** De kaartreis zit in de artikelchunk; niet geladen (netwerkfout) = gewone overgang. */
export const kaartReis = (id: string | null, openen: boolean, variant?: KaartVariant) => (id ? detailModule?.kaartReis(id, openen, variant) : undefined);
export const DetailView = lazyHerstel(() => laadDetail().then((m) => ({ default: m.DetailView })));
// Houd het componenttype gelijk zolang een artikel openstaat, ook als de module intussen laadt.
export function ArtikelDetail(props: React.ComponentProps<typeof DetailView>) {
  const [Component] = useState(() => detailModule?.DetailView ?? DetailView);
  return <Component {...props} />;
}
