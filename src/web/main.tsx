import { createRoot } from "react-dom/client";
import { MAIN, provideSchemas } from "../lib/gir/schema.ts";
import { App } from "./App.tsx";
import "./style.css";

provideSchemas(async () => {
  const [main, countries, types] = await Promise.all([
    import("../../schemas/gir-1.0/GLOBEXML_v1.0.xsd?raw"), import("../../schemas/gir-1.0/isoglobetypes_v1.1.xsd?raw"), import("../../schemas/gir-1.0/oecdglobetypes_v5.0.xsd?raw"),
  ]);
  return { [MAIN]: main.default, "isoglobetypes_v1.1.xsd": countries.default, "oecdglobetypes_v5.0.xsd": types.default };
});
createRoot(document.getElementById("root")!).render(<App />);
