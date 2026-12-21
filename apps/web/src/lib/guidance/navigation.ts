/**
 * A tour may change page only when the person asked for it (starting a tutorial, or Next/Back into a cross-page step). Any other change of page
 * while a tour is open is the person's own navigation, which pauses the tour instead of pulling them back.
 */
let requested = false;

export function requestTourNavigation(): void {
  requested = true;
}

export function consumeTourNavigation(): boolean {
  const value = requested;
  requested = false;
  return value;
}
