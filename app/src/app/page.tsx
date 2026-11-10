import { redirect } from "next/navigation";

// La home no tiene contenido propio: lleva al acceso de demo.
export default function HomePage() {
  redirect("/ingresar");
}
