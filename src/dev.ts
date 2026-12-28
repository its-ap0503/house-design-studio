import * as store from './store/store';
import * as press from './ui/blueprints/press';
import { panes, navigatorIfAny } from './ui/panes';
import { liveIfAny } from './view3d/live';

/** Handles for looking inside the running app from the browser's console and from tests. Not part of the built app. */
export function expose(): void {
  Object.assign(window, { hds: { store, press, panes, live: liveIfAny, nav: navigatorIfAny } });
}
