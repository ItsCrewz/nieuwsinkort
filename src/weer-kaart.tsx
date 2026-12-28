import { Component, Suspense, type ComponentType, type ReactNode } from "react";
import { lazyHerstel } from "./foutgrens";
import type { Weer } from "./types";

type Props = { W?: Weer; gegenereerd?: string };

// Een mislukte weerchunk laat de header ongemoeid.
class WeerGrens extends Component<{ children: ReactNode }, { fout: boolean }> {
  state = { fout: false };
  static getDerivedStateFromError() { return { fout: true }; }
  componentDidCatch() { console.error("CLIENT_WEER"); }
  render() { return this.state.fout ? null : this.props.children; }
}

// De import is injecteerbaar zodat tests het lazy pad zonder netwerk of klok doorlopen.
export function maakWeerKaart(laad: () => Promise<{ default: ComponentType<Props> }>) {
  const Kaart = lazyHerstel(laad);
  return function WeerKaart(props: Props) {
    return (
      <WeerGrens>
        <Suspense fallback={null}><Kaart {...props} /></Suspense>
      </WeerGrens>
    );
  };
}

export const WeerKaart = maakWeerKaart(() => import("./app-weer").then((m) => m.laadWeer()));
