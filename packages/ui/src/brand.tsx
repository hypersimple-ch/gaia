"use client";

import { useCallback, useState } from "react";

// The brand of an espace above its screens: its logo alone, or its name when it has no logo or when the logo
// fails to load (#252). A logo that fails is taken out, without leaving its room. The name stays in the page
// for screen readers while the logo stands for it; shown, it holds on two lines on a computer and one on a
// phone, then « … » (styles.css).
export function GaiaBrand({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  const logo = logoUrl && failed !== logoUrl ? logoUrl : null;
  // A logo may fail before React listens to it: an image already complete without a picture has failed.
  const watch = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) setFailed(image.getAttribute("src"));
  }, []);
  return (
    <header className="gaia-brand" data-logo={logo ? "" : undefined}>
      {logo && (
        // The browser loads the configured URL directly; don't proxy or optimize it.
        <img ref={watch} src={logo} alt="" referrerPolicy="no-referrer" onError={() => setFailed(logo)} />
      )}
      <span className="gaia-brand-name">{name}</span>
    </header>
  );
}
