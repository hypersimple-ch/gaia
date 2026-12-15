"use client";

import { ActionToast } from "../../../../src";

// A notification, as a screen shows the result of an action.
export default function Notification() {
  return <main className="gaia-screen"><ActionToast title="Modifications enregistrées." /></main>;
}
