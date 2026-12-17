import { GaiaScreen } from "../../../../src";

// A logo that loads, drawn without text.
const logo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96"><rect width="240" height="96" fill="#3B2F0B"/></svg>')}`;

// The brand of an espace in each of its states (#252): a logo that loads, a logo that fails (the bench answers
// 404 to any file it does not hold), no logo with a short name, no logo with a name too long for two lines.
const cases = [
  { id: "logo", name: "Boulangerie du Soleil", logoUrl: logo },
  { id: "echec", name: "Carbone Architectes", logoUrl: "/logos/introuvable.png" },
  { id: "court", name: "Rouge Conseil" },
  { id: "long", name: "Fiduciaire et Gérance du Léman SA, succursale de Lausanne, de la Riviera, du Chablais vaudois et de la Broye fribourgeoise" },
];

export default function Marque() {
  return cases.map(({ id, ...branding }) => (
    <section key={id} data-cas={id}>
      <GaiaScreen branding={{ kind: "enterprise", color: "#263E6C", ...branding }}><p>Contenu</p></GaiaScreen>
    </section>
  ));
}
