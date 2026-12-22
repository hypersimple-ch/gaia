import { GaiaScreen, GaiaScreenBrand } from "../../../../src";

const logo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96"><rect width="240" height="96" fill="#3B2F0B"/></svg>')}`;

// The brand of a screen shown a second time (#348): where its page asks for it, as the head of the drawer of a
// phone does. A screen of an espace with a logo and its name under it, then a screen without a brand, which
// shows nothing.
export default function MarqueReprise() {
  return (
    <>
      <div data-cas="espace">
        <GaiaScreen branding={{ kind: "enterprise", color: "#263E6C", name: "Boulangerie du Soleil", logo: { url: logo }, showName: true }}>
          <div data-reprise><GaiaScreenBrand /></div>
        </GaiaScreen>
      </div>
      <div data-cas="sans-marque">
        <GaiaScreen><div data-reprise><GaiaScreenBrand /></div></GaiaScreen>
      </div>
    </>
  );
}
