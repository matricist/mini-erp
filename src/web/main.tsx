import { createRoot } from "react-dom/client";
import { provideSchemas } from "../lib/gir/schema.ts";
import { App } from "./App.tsx";
import "./style.css";

provideSchemas(async (version) => {
  const [main, countries, types] = await Promise.all(version === "2.0" ? [
    import("../../schemas/gir-2.0/GLOBEXML_v2.0.xsd?raw"), import("../../schemas/gir-2.0/isoglobetypes_v1.1.xsd?raw"), import("../../schemas/gir-2.0/oecdglobetypes_v5.0.xsd?raw"),
  ] : [
    import("../../schemas/gir-1.0/GLOBEXML_v1.0.xsd?raw"), import("../../schemas/gir-1.0/isoglobetypes_v1.1.xsd?raw"), import("../../schemas/gir-1.0/oecdglobetypes_v5.0.xsd?raw"),
  ]);
  return { main: main.default, types: { "isoglobetypes_v1.1.xsd": countries.default, "oecdglobetypes_v5.0.xsd": types.default } };
});
createRoot(document.getElementById("root")!).render(<App />);
