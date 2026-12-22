import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";

/** En sida som inte finns, eller inte är öppen för den som är inloggad. Menyn står kvar. */
export default function FinnsInte() {
  return (
    <div className="m-sida">
      <Sidhuvud oga="404" titel="Sidan finns inte" />
    </div>
  );
}
