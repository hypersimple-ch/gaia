"use client";

import { Button, GaiaMarkdown, Tooltip, TooltipTrigger } from "../../../../src";

// The tooltips of two commands that write no delay: « Copier le code » of a block of code of @gaia/ui, and a
// button of an application, made of the TooltipTrigger @gaia/ui gives it (as « Refaire la réponse » of the chat).
export default function Tooltips() {
  return (
    <main className="gaia-screen" style={{ minHeight: 0, maxWidth: 520, padding: 24 }}>
      <GaiaMarkdown>{"```js\nconst total = 42;\n```"}</GaiaMarkdown>
      <TooltipTrigger>
        <Button className="gaia-button gaia-icon-button" aria-label="Refaire la réponse">↻</Button>
        <Tooltip className="gaia-tooltip">Refaire la réponse</Tooltip>
      </TooltipTrigger>
    </main>
  );
}
