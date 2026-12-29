/**
 * Everything that relies on Pi internals because Pi 1.12 has no public API for it.
 * Degrades safely outside fullscreen or if the internal hook is absent.
 */
import {
  type Component,
  type TUI,
  type TuiMouseEvent,
  isViewportTUI,
} from "@earendil-works/pi-tui";

type DispatchFn = (event: TuiMouseEvent) => unknown;

interface ViewportInternals {
  layoutRoot?: Component;
  dispatchMouseToLayout?: DispatchFn;
}

interface CaptureState {
  original: DispatchFn;
  handlers: Array<(event: TuiMouseEvent) => void>;
}

const NOTHING: Component = { render: () => [], invalidate() {} };
const captures = new WeakMap<TUI, CaptureState>();

export interface WrappedLayout {
  /** False once Pi has put its own layout back, as it does when switching out of fullscreen. */
  mounted(): boolean;
  undo(): void;
}

/** Wraps Pi's fullscreen layout root in a parent layout. Undefined outside fullscreen. */
export function wrapLayout(
  tui: TUI,
  wrap: (chat: Component) => Component
): WrappedLayout | undefined {
  if (!isViewportTUI(tui)) return undefined;
  const host = tui as typeof tui & ViewportInternals;
  const chat = host.layoutRoot;
  if (!chat) return undefined;
  const root = wrap(chat);
  host.setLayoutRoot(root);
  const mounted = () => host.layoutRoot === root;
  return {
    mounted,
    undo: () => {
      if (mounted()) host.setLayoutRoot(chat);
    },
  };
}

/**
 * Gives `onMouse` every mouse event outside an open overlay, instead of the components underneath. Safe across Pi's TUI Proxy and nested overlays.
 */
export function captureOutsideMouse(
  tui: TUI,
  onMouse: (event: TuiMouseEvent) => void
): () => void {
  const host = tui as unknown as ViewportInternals;
  let state = captures.get(tui);
  if (!state) {
    const original = (Reflect.getPrototypeOf(tui) as ViewportInternals | null)
      ?.dispatchMouseToLayout;
    if (!original) return () => {};
    state = { original, handlers: [] };
    captures.set(tui, state);
    const active = state;
    host.dispatchMouseToLayout = (event) => {
      active.handlers.at(-1)?.(event);
      return {
        handled: true,
        target: {
          component: NOTHING,
          originX: 0,
          originY: 0,
          width: event.width,
          height: event.height,
        },
      };
    };
  }

  state.handlers.push(onMouse);
  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    const index = state.handlers.lastIndexOf(onMouse);
    if (index >= 0) state.handlers.splice(index, 1);
    if (state.handlers.length === 0) {
      captures.delete(tui);
      if (isViewportTUI(tui)) host.dispatchMouseToLayout = state.original;
    }
  };
}
