import { useRef, useState, type SubmitEvent } from "react";
import { useAgentKeys, useAudit, useCreateAgentKey, useCreateUser, useRevokeAgentKey, useUpdateUser, useUsers } from "../api/hooks";
import { roles, type AgentKey, type Role } from "../api/types";
import { useAuth } from "../auth/auth";
import { EmptyState, ErrorMessage, PageHeader, Pagination, ScrollArea, Spinner } from "../components/ui";
import { formatDateTime } from "../lib/format";
import { auditActionLabel, roleLabel } from "../lib/labels";

function UsersSection() {
  const { user: me } = useAuth();
  const users = useUsers();
  const create = useCreateUser();
  const update = useUpdateUser();
  const [form, setForm] = useState({ email: "", displayName: "", password: "", role: "reader" as Role });

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    create.mutate(form, { onSuccess: () => setForm({ email: "", displayName: "", password: "", role: "reader" }) });
  };

  return (
    <section className="card overflow-hidden" aria-labelledby="users-title">
      <h2 id="users-title" className="border-b border-line px-4 py-3 font-semibold">
        Utilisateurs et rôles
      </h2>
      {users.isPending && <Spinner />}
      {users.isError && <ErrorMessage error={users.error} />}
      {users.data && (
        <ScrollArea label="Tableau des utilisateurs">
          <table className="w-full min-w-[40rem]">
            <caption className="sr-only">Comptes du tableau de bord</caption>
            <thead className="bg-panel-2">
              <tr>
                <th scope="col" className="table-head">Utilisateur</th>
                <th scope="col" className="table-head">Rôle</th>
                <th scope="col" className="table-head">Dernière connexion</th>
                <th scope="col" className="table-head">Accès</th>
              </tr>
            </thead>
            <tbody>
              {users.data.map((user) => {
                const self = user.id === me?.id;
                return (
                  <tr key={user.id} className="border-t border-line">
                    <td className="table-cell">
                      <span className="font-medium">{user.displayName}</span>
                      <span className="block font-mono text-xs text-muted">{user.email}</span>
                    </td>
                    <td className="table-cell">
                      <label htmlFor={`role-${user.id}`} className="sr-only">
                        Rôle de {user.displayName}
                      </label>
                      <select
                        id={`role-${user.id}`}
                        className="field max-w-40"
                        value={user.role}
                        disabled={self || update.isPending}
                        onChange={(e) => update.mutate({ id: user.id, role: e.target.value as Role })}
                      >
                        {roles.map((role) => (
                          <option key={role} value={role}>
                            {roleLabel[role]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="table-cell text-sm">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Jamais"}</td>
                    <td className="table-cell">
                      <button
                        type="button"
                        className={user.disabled ? "btn-secondary" : "btn-secondary text-red-800 dark:text-red-300"}
                        disabled={self || update.isPending}
                        aria-label={`${user.disabled ? "Réactiver" : "Désactiver"} le compte ${user.email}`}
                        onClick={() => update.mutate({ id: user.id, disabled: !user.disabled })}
                      >
                        {user.disabled ? "Réactiver" : "Désactiver"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollArea>
      )}
      {update.isError && <ErrorMessage error={update.error} />}
      <form onSubmit={submit} className="grid gap-3 border-t border-line p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_10rem_auto]" aria-label="Créer un utilisateur">
        <div>
          <label htmlFor="new-email" className="label">
            Adresse e-mail
          </label>
          <input id="new-email" type="email" required autoComplete="off" className="field" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div>
          <label htmlFor="new-name" className="label">
            Nom affiché
          </label>
          <input id="new-name" required maxLength={100} className="field" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        </div>
        <div>
          <label htmlFor="new-password" className="label">
            Mot de passe (12 caractères min.)
          </label>
          <input
            id="new-password"
            type="password"
            required
            minLength={12}
            autoComplete="new-password"
            className="field"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="new-role" className="label">
            Rôle
          </label>
          <select id="new-role" className="field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {roles.map((role) => (
              <option key={role} value={role}>
                {roleLabel[role]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <button type="submit" className="btn-primary w-full" disabled={create.isPending}>
            Créer
          </button>
        </div>
        {create.isError && (
          <div className="sm:col-span-2 xl:col-span-5">
            <ErrorMessage error={create.error} />
          </div>
        )}
      </form>
    </section>
  );
}

/** The full key is only in the creation response: it is shown once here and never stored by the dashboard. */
export function OneTimeKey({ created, onClose }: { created: AgentKey & { key: string }; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <div role="alertdialog" aria-labelledby="key-title" aria-describedby="key-help" className="rounded-lg border-2 border-amber-500 bg-amber-50 p-4 dark:bg-amber-950" data-testid="one-time-key">
      <h3 id="key-title" className="font-semibold text-amber-950 dark:text-amber-100">
        Clé « {created.name} » créée
      </h3>
      <p id="key-help" className="mt-1 text-sm text-amber-950 dark:text-amber-100">
        Copiez-la maintenant : elle ne sera plus jamais affichée. Le serveur n'en conserve qu'une empreinte SHA-256.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label htmlFor="new-key" className="sr-only">
          Clé d'agent
        </label>
        <input id="new-key" ref={field} readOnly className="field min-w-0 flex-1 font-mono text-xs" value={created.key} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn-secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(created.key);
              setCopied(true);
            } catch {
              field.current?.select();
            }
          }}
        >
          {copied ? "Copiée" : "Copier"}
        </button>
        <button type="button" className="btn-primary" onClick={onClose}>
          J'ai copié la clé
        </button>
      </div>
    </div>
  );
}

function AgentKeysSection() {
  const keys = useAgentKeys();
  const create = useCreateAgentKey();
  const revoke = useRevokeAgentKey();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<(AgentKey & { key: string }) | null>(null);

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    create.mutate(name.trim(), {
      onSuccess: (result) => {
        setCreated(result);
        setName("");
      },
    });
  };

  return (
    <section className="card overflow-hidden" aria-labelledby="keys-title">
      <h2 id="keys-title" className="border-b border-line px-4 py-3 font-semibold">
        Clés d'agent
      </h2>
      <div className="space-y-4 p-4">
        {created && (
          <OneTimeKey
            created={created}
            onClose={() => {
              setCreated(null);
              create.reset();
            }}
          />
        )}
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2" aria-label="Créer une clé d'agent">
          <div className="min-w-48 flex-1">
            <label htmlFor="key-name" className="label">
              Nom de l'agent
            </label>
            <input id="key-name" required maxLength={100} className="field" placeholder="web-01" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button type="submit" className="btn-primary" disabled={create.isPending || name.trim() === ""}>
            Générer une clé
          </button>
        </form>
        {create.isError && <ErrorMessage error={create.error} />}
      </div>
      {keys.isPending && <Spinner />}
      {keys.data && keys.data.length === 0 && <EmptyState>Aucune clé.</EmptyState>}
      {keys.data && keys.data.length > 0 && (
        <ScrollArea label="Tableau des clés d'agent">
          <table className="w-full min-w-[36rem]">
            <caption className="sr-only">Clés d'agent enregistrées (seul le préfixe est conservé en clair)</caption>
            <thead className="bg-panel-2">
              <tr>
                <th scope="col" className="table-head">Nom</th>
                <th scope="col" className="table-head">Préfixe</th>
                <th scope="col" className="table-head">Dernière utilisation</th>
                <th scope="col" className="table-head">État</th>
              </tr>
            </thead>
            <tbody>
              {keys.data.map((key) => (
                <tr key={key.id} className="border-t border-line">
                  <td className="table-cell font-medium">{key.name}</td>
                  <td className="table-cell font-mono text-xs">snt_{key.prefix}_…</td>
                  <td className="table-cell text-sm">{key.lastUsedAt ? formatDateTime(key.lastUsedAt) : "Jamais"}</td>
                  <td className="table-cell">
                    {key.revokedAt ? (
                      <span className="text-sm text-muted">Révoquée le {formatDateTime(key.revokedAt)}</span>
                    ) : (
                      <button
                        type="button"
                        className="btn-danger"
                        disabled={revoke.isPending}
                        aria-label={`Révoquer la clé ${key.name}`}
                        onClick={() => {
                          if (window.confirm(`Révoquer la clé « ${key.name} » ? L'agent qui l'utilise ne pourra plus envoyer d'événements.`)) revoke.mutate(key.id);
                        }}
                      >
                        Révoquer
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      )}
    </section>
  );
}

function AuditSection() {
  const [page, setPage] = useState(1);
  const audit = useAudit(page);
  return (
    <section className="card overflow-hidden" aria-labelledby="audit-title">
      <h2 id="audit-title" className="border-b border-line px-4 py-3 font-semibold">
        Journal d'audit
      </h2>
      {audit.isPending && <Spinner />}
      {audit.isError && <ErrorMessage error={audit.error} />}
      {audit.data && audit.data.items.length === 0 && <EmptyState>Aucune modification enregistrée.</EmptyState>}
      {audit.data && audit.data.items.length > 0 && (
        <>
          <ScrollArea label="Tableau du journal d'audit">
            <table className="w-full min-w-[40rem]">
              <caption className="sr-only">Modifications de configuration, d'incidents et de comptes</caption>
              <thead className="bg-panel-2">
                <tr>
                  <th scope="col" className="table-head">Date</th>
                  <th scope="col" className="table-head">Auteur</th>
                  <th scope="col" className="table-head">Action</th>
                  <th scope="col" className="table-head">Cible</th>
                  <th scope="col" className="table-head">Détails</th>
                </tr>
              </thead>
              <tbody>
                {audit.data.items.map((entry) => (
                  <tr key={entry.id} className="border-t border-line">
                    <td className="table-cell font-mono text-xs whitespace-nowrap">{formatDateTime(entry.at)}</td>
                    <td className="table-cell text-sm">{entry.actorEmail ?? "système"}</td>
                    <td className="table-cell text-sm">{auditActionLabel[entry.action] ?? entry.action}</td>
                    <td className="table-cell font-mono text-xs">
                      {entry.targetType}:{entry.targetId.slice(0, 18)}
                    </td>
                    <td className="table-cell">
                      <code className="block max-w-[24rem] font-mono text-xs break-all text-muted">{JSON.stringify(entry.details)}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
          <Pagination page={audit.data.page} total={audit.data.total} limit={audit.data.limit} onPage={setPage} />
        </>
      )}
    </section>
  );
}

export function AdminPage() {
  return (
    <>
      <PageHeader title="Administration" description="Comptes, rôles, clés d'agent et journal d'audit. Réservé au rôle Administrateur." />
      <div className="space-y-6">
        <UsersSection />
        <AgentKeysSection />
        <AuditSection />
      </div>
    </>
  );
}
