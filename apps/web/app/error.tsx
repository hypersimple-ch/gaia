"use client";

export default function TenantError() {
  return (
    <main className="tenant">
      <section className="tenant-shell tenant-panel" aria-labelledby="unavailable-heading">
        <h1 id="unavailable-heading">Espace indisponible</h1>
        <p>Nous n’avons pas pu ouvrir votre espace. Réessayez dans un instant.</p>
        <a href="/">Réessayer</a>
      </section>
    </main>
  );
}
