"use client";

import { Toast, ToastQueue } from "@heroui/react";
import { useEffect, useState } from "react";
import { Pictogram } from "./notice";

type ActionResult = { message?: string; error?: boolean; href?: string; linkLabel?: string };

export function ActionToast({ message, error, href, linkLabel, onDismiss }: ActionResult & { onDismiss?: () => void }) {
  const [queue] = useState(() => new ToastQueue<ActionResult>({ exitDuration: 0, maxVisibleToasts: 1 }));

  useEffect(() => {
    if (!message) return;
    const key = queue.add({ message, error, href, linkLabel }, { timeout: error ? 0 : href ? 15_000 : 5_000 });
    return () => queue.close(key);
  }, [queue, message, error, href, linkLabel]);

  return (
    <Toast.Provider queue={queue} placement="bottom" width="24rem" className="gaia-action-toast-region" aria-label="Notifications">
      {({ toast }) => (
        <Toast toast={toast} className="gaia-action-toast" data-error={toast.content.error || undefined}>
          <Toast.Indicator>
            <Pictogram name={toast.content.error ? "alerte" : "coche"} />
          </Toast.Indicator>
          <Toast.Content>
            <Toast.Title>{toast.content.message}</Toast.Title>
            {toast.content.href && <a href={toast.content.href}>{toast.content.linkLabel}</a>}
          </Toast.Content>
          <Toast.CloseButton aria-label="Fermer la notification" onPress={onDismiss} />
        </Toast>
      )}
    </Toast.Provider>
  );
}
