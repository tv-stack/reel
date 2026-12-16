// Minimal lazy component loader for Solid universal mode: loads a secondary UI chunk on first use
// without writing signals during component setup.
import { createSignal, Show, type Element } from "solid-js";

export function lazyComponent<P extends object>(load: () => Promise<{ default: (props: P) => Element }>): (props: P) => Element {
  let resolved: ((props: P) => Element) | null = null;
  let pending: Promise<(props: P) => Element> | null = null;
  return (props: P): Element => {
    if (resolved) return resolved(props);
    const [comp, setComp] = createSignal<((props: P) => Element) | null>(null, { ownedWrite: true });
    pending ??= load().then((m) => (resolved = m.default));
    void pending.then((fn) => setComp(() => fn));
    return <Show when={comp()}>{(Loaded) => Loaded()(props)}</Show>;
  };
}
