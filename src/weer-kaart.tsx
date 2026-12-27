import { Suspense, type ComponentType } from "react";
import { Foutgrens, lazyHerstel } from "./foutgrens";
import type { Weer } from "./types";

type Props = { W?: Weer; bionic: boolean };

// Minimumhoogte (.wx-ph): fallback tijdens het laden én foutuitkomst, zodat de feed eronder niet verschuift.
export function WeerRuimte() {
  return <section className="wx wx-ph" aria-busy="true" aria-label="Weer wordt geladen" />;
}

// De import is injecteerbaar zodat tests het lazy pad zonder netwerk of klok doorlopen.
export function maakWeerKaart(laad: () => Promise<{ default: ComponentType<Props> }>) {
  const Kaart = lazyHerstel(laad);
  return function WeerKaart(props: Props) {
    return (
      <Foutgrens code="CLIENT_WEER" herstel={Kaart.herstel} ruimte="wx wx-ph">
        <Suspense fallback={<WeerRuimte />}><Kaart {...props} /></Suspense>
      </Foutgrens>
    );
  };
}

export const WeerKaart = maakWeerKaart(() => import("./app-weer").then((m) => ({ default: m.WeatherBox })));
