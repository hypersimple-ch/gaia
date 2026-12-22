import { GaiaBrandingPreview, GaiaScreen } from "../../../../src";

// A logo that loads, drawn without text, in the colours given.
const drawing = (...fills) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96">${
  fills.map((fill, index) => `<rect x="${index * 240 / fills.length}" width="${240 / fills.length}" height="96" fill="${fill}"/>`).join("")}</svg>`)}`;
const logo = drawing("#3B2F0B");

// The brand of an espace in each of its states (#252): a logo that loads, a logo that fails (the bench answers
// 404 to any file it does not hold), no logo with a short name, no logo with a name too long for two lines. Then a logo too clear for the light
// backgrounds (#234): pale yellow, at the colour Gaia keeps for it; white, at the couleur primaire; of several
// colours, on a plate, the same under another couleur primaire; with a logo for a light background, which takes
// its place. Then the two logos shown as they are (#353), one with a white part and no background, one too clear
// kept on a background of its own: alone, and with a logo for a light background, which takes their place too.
// Last, a name with a word longer than any screen. After the brands, the preview of an apparence, with a logo on
// its plate: it is no brand of a screen, and is marked apart.
const cases = [
  { id: "logo", name: "Boulangerie du Soleil", logo: { url: logo } },
  { id: "echec", name: "Carbone Architectes", logo: { url: "/logos/introuvable.png" } },
  { id: "court", name: "Rouge Conseil" },
  { id: "long", name: "Fiduciaire et Gérance du Léman SA, succursale de Lausanne, de la Riviera, du Chablais vaudois et de la Broye fribourgeoise" },
  { id: "jaune", name: "Miel du Jura", logo: { url: drawing("#FBBC51"), correction: "darken", displayColor: "#E5A42C" } },
  { id: "blanc", name: "Neige SA", color: "#D00013", logo: { url: drawing("#FFFFFF"), correction: "primary" } },
  { id: "plaque", name: "Pastel & Cie", logo: { url: drawing("#FFFFFF", "#9CCDF1"), correction: "plate" } },
  { id: "plaque-rouge", name: "Pastel & Cie", color: "#D00013", logo: { url: drawing("#FFFFFF", "#9CCDF1"), correction: "plate" } },
  { id: "fond-clair", name: "Pastel & Fils", logo: { url: drawing("#FFFFFF", "#9CCDF1"), correction: "plate" }, lightLogo: { url: logo } },
  { id: "en-partie-blanc", name: "Alpe", logo: { url: drawing("#F59A6B", "#FFFFFF"), correction: "partly-white" } },
  { id: "en-partie-blanc-fond-clair", name: "Alpe", logo: { url: drawing("#F59A6B", "#FFFFFF"), correction: "partly-white" }, lightLogo: { url: logo } },
  { id: "propre-fond", name: "Soleil", logo: { url: drawing("#F2C94C", "#F2C94D"), correction: "own-background" } },
  { id: "propre-fond-fond-clair", name: "Soleil", logo: { url: drawing("#F2C94C", "#F2C94D"), correction: "own-background" }, lightLogo: { url: logo } },
  { id: "mot", name: `Atelier des Alpes ${"W".repeat(82)}` },
];

export default function Marque() {
  return (
    <>
      {cases.map(({ id, ...branding }) => (
        <section key={id} data-cas={id}>
          <GaiaScreen branding={{ kind: "enterprise", color: "#263E6C", ...branding }}><p>Contenu</p></GaiaScreen>
        </section>
      ))}
      <section data-apercu="">
        <GaiaBrandingPreview branding={{ name: "Pastel & Cie", color: "#D00013", showName: false, lightLogo: null,
          logo: { url: drawing("#FFFFFF", "#9CCDF1"), correction: "plate" } }} />
      </section>
    </>
  );
}
