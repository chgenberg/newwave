import { KontoKort, ledtext, oga, rubrik } from "@/components/konto/KontoKort";

/** Sidan som visas när en adress inte finns, eller inte är öppen för den som är inloggad. */
export default function FinnsInte() {
  return (
    <KontoKort hem={null}>
      <p className={oga}>404</p>
      <h1 className={rubrik}>Sidan finns inte</h1>
      <p className={ledtext}>Kontrollera adressen, eller be om en ny länk.</p>
    </KontoKort>
  );
}
