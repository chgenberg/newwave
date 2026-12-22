import { KontoKort, oga, rubrik } from "@/components/konto/KontoKort";
import { LoginForm } from "@/components/newwave/LoginForm";

/** Lösenordssidan framför demot och besöksstatistiken (mallen): ett kort mitt på den grå botten. */
export function LoginScreen({ title, label = "Next Wave Production", next, scope, under }: { title: string; label?: string; next: string; scope?: "admin"; under?: React.ReactNode }) {
  return (
    <KontoKort hem={null} under={under}>
      <p className={oga}>{label}</p>
      <h1 className={rubrik}>{title}</h1>
      <LoginForm next={next} scope={scope} />
    </KontoKort>
  );
}
