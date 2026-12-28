import type { PlanEditor } from '@/plan/editor';
import type { SceneEditor } from '@/view3d/editor';
import { Navigator } from '@/view3d/navigate';
import { liveView } from '@/view3d/live';

/** The editors that are on screen now, for menus and keys that act on them. */
export const panes: { plan: PlanEditor | null; scene: SceneEditor | null; last: 'plan' | 'scene'; framing: boolean } = { plan: null, scene: null, last: 'plan', framing: false };

let nav: Navigator | null = null;
/** The 3D view's camera. It keeps its place while the view is out of sight. */
export const navigator3d = (): Navigator => (nav ??= new Navigator(liveView()));
/** The same, but only when the 3D view has been on screen before. */
export const navigatorIfAny = (): Navigator | null => nav;
