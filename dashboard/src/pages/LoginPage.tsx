import { useState, type SubmitEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/auth";
import { MoonIcon, ShieldIcon, SunIcon } from "../components/icons";
import { useTheme } from "../theme/theme";

export function LoginPage() {
  const { user, login } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  if (user) return <Navigate to={from} replace />;

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(email, password);
      await navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError("Trop de tentatives. Réessayez dans quelques minutes.");
      else if (err instanceof ApiError && err.status === 401) setError("Adresse e-mail ou mot de passe incorrect.");
      else setError("Connexion impossible. Le serveur est-il démarré ?");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between">
          <span className="flex items-center gap-2 text-xl font-semibold">
            <ShieldIcon className="text-accent" width={28} height={28} />
            Sentinelle
          </span>
          <button type="button" className="btn-secondary px-2" onClick={toggle} aria-label={theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre"}>
            {theme === "dark" ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6" aria-labelledby="login-title" noValidate={false}>
          <div>
            <h1 id="login-title" className="text-xl font-semibold">
              Connexion
            </h1>
            <p className="mt-1 text-sm text-muted">Détection d'intrusion et supervision de sécurité.</p>
          </div>
          <div>
            <label htmlFor="email" className="label">
              Adresse e-mail
            </label>
            <input id="email" type="email" autoComplete="username" required className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label htmlFor="password" className="label">
              Mot de passe
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              className="field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-200">
              {error}
            </p>
          )}
          <button type="submit" className="btn-primary w-full" disabled={pending}>
            {pending ? "Connexion…" : "Se connecter"}
          </button>
        </form>
        <p className="mt-4 text-center text-xs text-muted">Instance locale de démonstration · données synthétiques uniquement</p>
      </div>
    </main>
  );
}
