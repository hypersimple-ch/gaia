import { Console } from "./console";

// The bar of the console that arrives folded, as the server renders it for a browser that kept it so.
export default function BarreConsole() {
  return <Console defaultCollapsed />;
}
